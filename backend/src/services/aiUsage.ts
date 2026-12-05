import mongoose, { Types } from 'mongoose'
import AIUsage, { type AIUsageScope, type AIUsageWindow } from '../models/AIUsage.js'
import { AIServiceError } from '../ai/aiErrors.js'
import { getWorkspaceAccess } from './workspaceAccess.js'

export interface AIUsageContext { userId: string; workspaceId: string; feature: string }
export interface AIUsageOutcome { outputCharacters?: number; inputTokens?: number; outputTokens?: number }
export interface AIUsageConfiguration {
  userDailyRequests: number; workspaceDailyRequests: number; userFeatureDailyRequests: number; workspaceFeatureDailyRequests: number
  userMinuteRequests: number; workspaceMinuteRequests: number; userConcurrent: number; workspaceConcurrent: number; retentionDays: number
}

const defaults: AIUsageConfiguration = {
  userDailyRequests: 1_000,
  workspaceDailyRequests: 10_000,
  userFeatureDailyRequests: 1_000,
  workspaceFeatureDailyRequests: 5_000,
  userMinuteRequests: 30,
  workspaceMinuteRequests: 600,
  userConcurrent: 5,
  workspaceConcurrent: 50,
  retentionDays: 90,
}

function configuredNumber(key: string, fallback: number, minimum: number, maximum: number): number {
  const raw = process.env[key]?.trim()
  if (!raw) return fallback
  const parsed = Number(raw)
  return Number.isInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback
}

export function getAIUsageConfiguration(): AIUsageConfiguration {
  return {
    userDailyRequests: configuredNumber('AI_USER_DAILY_REQUEST_LIMIT', defaults.userDailyRequests, 1, 100_000),
    workspaceDailyRequests: configuredNumber('AI_WORKSPACE_DAILY_REQUEST_LIMIT', defaults.workspaceDailyRequests, 1, 1_000_000),
    userFeatureDailyRequests: configuredNumber('AI_USER_FEATURE_DAILY_REQUEST_LIMIT', defaults.userFeatureDailyRequests, 1, 100_000),
    workspaceFeatureDailyRequests: configuredNumber('AI_WORKSPACE_FEATURE_DAILY_REQUEST_LIMIT', defaults.workspaceFeatureDailyRequests, 1, 1_000_000),
    userMinuteRequests: configuredNumber('AI_USER_PER_MINUTE_LIMIT', defaults.userMinuteRequests, 1, 10_000),
    workspaceMinuteRequests: configuredNumber('AI_WORKSPACE_PER_MINUTE_LIMIT', defaults.workspaceMinuteRequests, 1, 100_000),
    userConcurrent: configuredNumber('AI_MAX_CONCURRENT_REQUESTS_PER_USER', defaults.userConcurrent, 1, 100),
    workspaceConcurrent: configuredNumber('AI_MAX_CONCURRENT_REQUESTS_PER_WORKSPACE', defaults.workspaceConcurrent, 1, 1_000),
    retentionDays: configuredNumber('AI_USAGE_RETENTION_DAYS', defaults.retentionDays, 7, 365),
  }
}

function utcWindows(now: Date) {
  const day = now.toISOString().slice(0, 10)
  const minute = now.toISOString().slice(0, 16)
  const secondsUntilDayReset = Math.max(1, Math.ceil((Date.parse(`${day}T24:00:00.000Z`) - now.getTime()) / 1_000))
  const secondsUntilMinuteReset = Math.max(1, 60 - now.getUTCSeconds())
  return { day, minute, secondsUntilDayReset, secondsUntilMinuteReset }
}

interface BucketSpec { scope: AIUsageScope; scopeId: Types.ObjectId; feature: string; window: AIUsageWindow; period: string; limit: number; concurrency?: number; retryAfter: number }

async function reserveBucket(spec: BucketSpec, expiresAt: Date): Promise<boolean> {
  const filter = { scope: spec.scope, scopeId: spec.scopeId, feature: spec.feature, window: spec.window, period: spec.period,
    requestCount: { $lt: spec.limit }, ...(spec.concurrency ? { inFlight: { $lt: spec.concurrency } } : {}) }
  const update = { $inc: { requestCount: 1, ...(spec.concurrency ? { inFlight: 1 } : {}) }, $setOnInsert: { expiresAt } }
  try {
    const updated = await AIUsage.findOneAndUpdate(filter, update, { upsert: true, new: true, setDefaultsOnInsert: true }).select('_id').lean()
    return Boolean(updated)
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const updated = await AIUsage.findOneAndUpdate(filter, update, { new: true }).select('_id').lean()
      return Boolean(updated)
    }
    throw error
  }
}

function bucketSpecs(context: AIUsageContext, config: AIUsageConfiguration, now: Date): BucketSpec[] {
  const windows = utcWindows(now)
  const userId = new Types.ObjectId(context.userId)
  const workspaceId = new Types.ObjectId(context.workspaceId)
  return [
    { scope: 'user', scopeId: userId, feature: '*', window: 'day', period: windows.day, limit: config.userDailyRequests, retryAfter: windows.secondsUntilDayReset },
    { scope: 'user', scopeId: userId, feature: context.feature, window: 'day', period: windows.day, limit: config.userFeatureDailyRequests, retryAfter: windows.secondsUntilDayReset },
    { scope: 'workspace', scopeId: workspaceId, feature: '*', window: 'day', period: windows.day, limit: config.workspaceDailyRequests, retryAfter: windows.secondsUntilDayReset },
    { scope: 'workspace', scopeId: workspaceId, feature: context.feature, window: 'day', period: windows.day, limit: config.workspaceFeatureDailyRequests, retryAfter: windows.secondsUntilDayReset },
    { scope: 'user', scopeId: userId, feature: '*', window: 'minute', period: windows.minute, limit: config.userMinuteRequests, concurrency: config.userConcurrent, retryAfter: windows.secondsUntilMinuteReset },
    { scope: 'workspace', scopeId: workspaceId, feature: '*', window: 'minute', period: windows.minute, limit: config.workspaceMinuteRequests, concurrency: config.workspaceConcurrent, retryAfter: windows.secondsUntilMinuteReset },
  ]
}

async function rollbackReservations(specs: BucketSpec[], expiresAt: Date): Promise<void> {
  await Promise.all(specs.map((spec) => AIUsage.updateOne(
    { scope: spec.scope, scopeId: spec.scopeId, feature: spec.feature, window: spec.window, period: spec.period },
    { $inc: { requestCount: -1, ...(spec.concurrency ? { inFlight: -1 } : {}) }, $setOnInsert: { expiresAt } },
  ).catch(() => undefined)))
}

export async function withAIUsage<T>(context: AIUsageContext, inputCharacters: number, operation: () => Promise<T>, outcome: (result: T) => AIUsageOutcome = () => ({})): Promise<T> {
  if (!mongoose.isObjectIdOrHexString(context.userId) || !mongoose.isObjectIdOrHexString(context.workspaceId)
    || !/^[a-z][a-z0-9-]{1,63}$/.test(context.feature) || !Number.isSafeInteger(inputCharacters) || inputCharacters < 0) {
    throw new AIServiceError('AI_INVALID_REQUEST', 400, 'The AI request context is invalid.')
  }
  let access
  try { access = await getWorkspaceAccess(context.workspaceId, context.userId) } catch { throw new AIServiceError('AI_USAGE_UNAVAILABLE', 503, 'AI usage controls are temporarily unavailable. Please try again.') }
  if (!access.workspace) throw new AIServiceError('AI_WORKSPACE_NOT_FOUND', 404, 'Workspace was not found.')
  if (!access.role) throw new AIServiceError('AI_WORKSPACE_FORBIDDEN', 403, 'You do not have access to this workspace.')

  const now = new Date()
  const config = getAIUsageConfiguration()
  const specs = bucketSpecs(context, config, now)
  const reserved: BucketSpec[] = []
  try {
    for (const spec of specs) {
      const keepDays = spec.window === 'day' ? config.retentionDays : 2
      const expiresAt = new Date(now.getTime() + keepDays * 24 * 60 * 60 * 1_000)
      if (!await reserveBucket(spec, expiresAt)) {
        await rollbackReservations(reserved, new Date(now.getTime() + config.retentionDays * 24 * 60 * 60 * 1_000))
        throw new AIServiceError('AI_USAGE_LIMIT', 429, 'You have reached the AI usage limit for this time window. Please retry after it resets.', spec.retryAfter)
      }
      reserved.push(spec)
    }
  } catch (error) {
    if (error instanceof AIServiceError) throw error
    await rollbackReservations(reserved, new Date(now.getTime() + config.retentionDays * 24 * 60 * 60 * 1_000))
    throw new AIServiceError('AI_USAGE_UNAVAILABLE', 503, 'AI usage controls are temporarily unavailable. Please try again.')
  }

  try {
    const result = await operation()
    let metrics: AIUsageOutcome
    try { metrics = outcome(result) } catch { metrics = {} }
    await finishUsage(specs, inputCharacters, metrics, true).catch(() => undefined)
    return result
  } catch (error) {
    await finishUsage(specs, inputCharacters, {}, false).catch(() => undefined)
    throw error
  }
}

async function finishUsage(specs: BucketSpec[], inputCharacters: number, metrics: AIUsageOutcome, success: boolean): Promise<void> {
  const daily = specs.filter((spec) => spec.window === 'day')
  const concurrency = specs.filter((spec) => spec.concurrency)
  await Promise.all([
    ...daily.map((spec) => AIUsage.updateOne(
    { scope: spec.scope, scopeId: spec.scopeId, feature: spec.feature, window: spec.window, period: spec.period },
    { $inc: {
      ...(success ? { successfulRequests: 1 } : { failedRequests: 1 }),
      ...(spec.feature !== '*' ? { inputCharacters, ...(metrics.outputCharacters ? { outputCharacters: metrics.outputCharacters } : {}), ...(metrics.inputTokens ? { inputTokens: metrics.inputTokens } : {}), ...(metrics.outputTokens ? { outputTokens: metrics.outputTokens } : {}) } : {}),
    } },
    )),
    ...concurrency.map((spec) => AIUsage.updateOne(
      { scope: spec.scope, scopeId: spec.scopeId, feature: spec.feature, window: spec.window, period: spec.period },
      { $inc: { inFlight: -1 } },
    )),
  ])
}
