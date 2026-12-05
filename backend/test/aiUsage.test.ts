import assert from 'node:assert/strict'
import test from 'node:test'
import AIUsage from '../src/models/AIUsage.js'
import Workspace from '../src/models/Workspace.js'
import { AIServiceError, aiErrorPayload, mapGeminiError } from '../src/ai/aiErrors.js'
import { withAIUsage } from '../src/services/aiUsage.js'
import { GeminiProvider } from '../src/ai/gemini.js'
import { textGenerationRequestSchema } from '../src/ai/requestSchemas.js'
import { getWorkspaceAccess } from '../src/services/workspaceAccess.js'

const userId = '507f1f77bcf86cd799439011'
const workspaceId = '507f1f77bcf86cd799439012'
type UsageRow = Record<string, unknown> & { requestCount: number; inFlight: number }
const rows = new Map<string, UsageRow>()
const envKeys = [
  'AI_USER_DAILY_REQUEST_LIMIT', 'AI_WORKSPACE_DAILY_REQUEST_LIMIT', 'AI_USER_FEATURE_DAILY_REQUEST_LIMIT',
  'AI_WORKSPACE_FEATURE_DAILY_REQUEST_LIMIT', 'AI_USER_PER_MINUTE_LIMIT', 'AI_WORKSPACE_PER_MINUTE_LIMIT',
  'AI_MAX_CONCURRENT_REQUESTS_PER_USER', 'AI_MAX_CONCURRENT_REQUESTS_PER_WORKSPACE', 'AI_USAGE_RETENTION_DAYS',
  'GEMINI_API_KEY', 'GEMINI_MODEL', 'GEMINI_REQUEST_TIMEOUT_MS',
  'AI_MAX_INPUT_CHARACTERS',
]
const originalEnv = new Map(envKeys.map((key) => [key, process.env[key]]))
const originalFindWorkspace = Workspace.findById
const originalFindUsage = AIUsage.findOneAndUpdate
const originalUpdateUsage = AIUsage.updateOne

function chain<T>(value: T) {
  return { select() { return this }, lean: async () => value }
}

function keyOf(filter: Record<string, unknown>): string {
  return [filter.scope, String(filter.scopeId), filter.feature, filter.window, filter.period].join(':')
}

function installMocks(isMember = true) {
  rows.clear()
  Workspace.findById = (() => Promise.resolve({ members: isMember ? [{ user: { toString: () => userId }, role: 'member' }] : [] })) as unknown as typeof Workspace.findById
  AIUsage.findOneAndUpdate = ((filter: Record<string, unknown>, update: Record<string, unknown>, options?: { upsert?: boolean }) => {
    const key = keyOf(filter)
    let row = rows.get(key)
    if (!row && options?.upsert) {
      row = { requestCount: 0, inFlight: 0 }
      rows.set(key, row)
    }
    if (!row) return chain(null)
    const requestLimit = filter.requestCount as { $lt: number }
    const inflightLimit = filter.inFlight as { $lt: number } | undefined
    if (row.requestCount >= requestLimit.$lt || (inflightLimit && row.inFlight >= inflightLimit.$lt)) return chain(null)
    const inc = update.$inc as Record<string, number>
    for (const [field, value] of Object.entries(inc)) row[field] = Number(row[field] ?? 0) + value
    return chain({ _id: key })
  }) as unknown as typeof AIUsage.findOneAndUpdate
  AIUsage.updateOne = ((filter: Record<string, unknown>, update: Record<string, unknown>) => {
    const row = rows.get(keyOf(filter))
    if (row) {
      const inc = update.$inc as Record<string, number>
      for (const [field, value] of Object.entries(inc)) row[field] = Number(row[field] ?? 0) + value
    }
    return Promise.resolve({ acknowledged: true, matchedCount: row ? 1 : 0, modifiedCount: row ? 1 : 0, upsertedCount: 0, upsertedId: null })
  }) as unknown as typeof AIUsage.updateOne
}

function restore() {
  Workspace.findById = originalFindWorkspace
  AIUsage.findOneAndUpdate = originalFindUsage
  AIUsage.updateOne = originalUpdateUsage
  rows.clear()
  for (const [key, value] of originalEnv) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
}

test('usage is aggregated without prompt or response data', async () => {
  installMocks()
  try {
    assert.equal((await getWorkspaceAccess(workspaceId, userId)).role, 'member')
    await withAIUsage({ userId, workspaceId, feature: 'meeting-notes' }, 320, async () => 'Generated meeting overview', (result) => ({ outputCharacters: result.length, inputTokens: 80, outputTokens: 30 }))
    const dailyFeature = [...rows.entries()].find(([key]) => key.startsWith(`user:${userId}:meeting-notes:day:`))?.[1]
    assert.equal(dailyFeature?.requestCount, 1)
    assert.equal(dailyFeature?.successfulRequests, 1)
    assert.equal(dailyFeature?.inputCharacters, 320)
    assert.equal(dailyFeature?.outputCharacters, 26)
    assert.equal(dailyFeature?.inputTokens, 80)
    assert.equal(dailyFeature?.outputTokens, 30)
    assert.ok(!JSON.stringify([...rows.values()]).includes('Generated meeting overview'))
  } finally { restore() }
})

test('daily limits reject extra provider calls with a safe retry response', async () => {
  installMocks()
  process.env.AI_USER_DAILY_REQUEST_LIMIT = '1'
  try {
    await withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, async () => 'ok')
    await assert.rejects(withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, async () => 'unreachable'), (error: unknown) => {
      assert.ok(error instanceof AIServiceError)
      assert.equal(error.code, 'AI_USAGE_LIMIT')
      assert.equal(error.statusCode, 429)
      const response = aiErrorPayload(error)
      assert.equal(response.body.error.retryable, true)
      assert.ok((response.retryAfterSeconds ?? 0) > 0)
      return true
    })
  } finally { restore() }
})

test('workspace and feature limits are enforced independently', async () => {
  installMocks()
  process.env.AI_USER_DAILY_REQUEST_LIMIT = '20'
  process.env.AI_USER_FEATURE_DAILY_REQUEST_LIMIT = '20'
  process.env.AI_USER_PER_MINUTE_LIMIT = '20'
  process.env.AI_WORKSPACE_DAILY_REQUEST_LIMIT = '1'
  try {
    await withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, async () => 'ok')
    await assert.rejects(withAIUsage({ userId, workspaceId, feature: 'meeting-notes' }, 10, async () => 'unreachable'), (error: unknown) => error instanceof AIServiceError && error.code === 'AI_USAGE_LIMIT')
  } finally { restore() }

  installMocks()
  process.env.AI_USER_DAILY_REQUEST_LIMIT = '20'
  process.env.AI_USER_FEATURE_DAILY_REQUEST_LIMIT = '1'
  process.env.AI_USER_PER_MINUTE_LIMIT = '20'
  try {
    await withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, async () => 'ok')
    await assert.rejects(withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, async () => 'unreachable'), (error: unknown) => error instanceof AIServiceError && error.code === 'AI_USAGE_LIMIT')
  } finally { restore() }

})

test('concurrent calls cannot exceed the per-user in-flight limit', async () => {
  installMocks()
  process.env.AI_USER_DAILY_REQUEST_LIMIT = '20'
  process.env.AI_USER_FEATURE_DAILY_REQUEST_LIMIT = '20'
  process.env.AI_USER_PER_MINUTE_LIMIT = '20'
  process.env.AI_MAX_CONCURRENT_REQUESTS_PER_USER = '1'
  let release!: () => void
  const pending = new Promise<string>((resolve) => { release = () => resolve('ok') })
  try {
    const first = withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, () => pending)
    await new Promise((resolve) => setImmediate(resolve))
    await assert.rejects(withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, async () => 'unreachable'), (error: unknown) => error instanceof AIServiceError && error.code === 'AI_USAGE_LIMIT')
    release()
    assert.equal(await first, 'ok')
    const minute = [...rows.entries()].find(([key]) => key.startsWith(`user:${userId}:*:minute:`))?.[1]
    assert.equal(minute?.inFlight, 0)
  } finally { restore() }
})

test('workspace membership is checked before usage is recorded', async () => {
  installMocks(false)
  try {
    await assert.rejects(withAIUsage({ userId, workspaceId, feature: 'workspace-chat' }, 10, async () => 'unreachable'), (error: unknown) => error instanceof AIServiceError && error.code === 'AI_WORKSPACE_FORBIDDEN')
    assert.equal(rows.size, 0)
  } finally { restore() }
})

test('invalid workspace IDs and oversized generation inputs are rejected', async () => {
  await assert.rejects(withAIUsage({ userId, workspaceId: 'invalid', feature: 'workspace-chat' }, 1, async () => 'unreachable'), (error: unknown) => error instanceof AIServiceError && error.code === 'AI_INVALID_REQUEST')
  process.env.AI_MAX_INPUT_CHARACTERS = '1000'
  try {
    assert.throws(() => textGenerationRequestSchema.parse({ prompt: 'a'.repeat(1001) }), (error: unknown) => error instanceof AIServiceError && error.code === 'AI_INVALID_REQUEST')
  } finally { restore() }
})

test('provider errors are mapped to generic safe messages', () => {
  const error = mapGeminiError(new Error('secret-provider-detail'))
  assert.equal(error.code, 'AI_PROVIDER_ERROR')
  assert.ok(!error.message.includes('secret-provider-detail'))
})

test('missing Gemini configuration fails safely without exposing details', async () => {
  const oldKey = process.env.GEMINI_API_KEY
  const oldModel = process.env.GEMINI_MODEL
  delete process.env.GEMINI_API_KEY
  delete process.env.GEMINI_MODEL
  try {
    await assert.rejects(new GeminiProvider().generateText({ prompt: 'A valid test prompt.' }), (error: unknown) => {
      assert.ok(error instanceof AIServiceError)
      assert.equal(error.code, 'AI_NOT_CONFIGURED')
      assert.ok(!error.message.includes('GEMINI_API_KEY'))
      return true
    })
  } finally {
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY
    else process.env.GEMINI_API_KEY = oldKey
    if (oldModel === undefined) delete process.env.GEMINI_MODEL
    else process.env.GEMINI_MODEL = oldModel
  }
})
