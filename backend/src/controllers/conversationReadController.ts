import type { RequestHandler } from 'express'
import mongoose, { Types } from 'mongoose'
import ConversationRead from '../models/ConversationRead.js'
import Message from '../models/Message.js'
import Project from '../models/Project.js'
import User from '../models/User.js'
import Workspace from '../models/Workspace.js'
import { publishMessageRead, publishUnreadCount } from '../realtime/socketServer.js'
import { getWorkspaceAccess } from '../services/workspaceAccess.js'

interface ConversationDescriptor {
  workspaceId: Types.ObjectId
  projectId: Types.ObjectId | null
}

interface ReaderSummary {
  id: string
  name: string
  avatar: string | null
  lastReadMessage: string
  lastReadMessageAt: string
  lastReadAt: string
}

function fail(response: Parameters<RequestHandler>[1], status: number, message: string): void {
  response.status(status).json({ success: false, message })
}

function routeId(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value) ? value : null
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sameConversation(message: { workspace: Types.ObjectId; project?: Types.ObjectId }, workspaceId: string, projectId: string | null): boolean {
  return message.workspace.toString() === workspaceId && (message.project?.toString() ?? null) === projectId
}

function conversationFilter(userId: string, workspaceId: string, projectId: string | null) {
  return {
    user: new Types.ObjectId(userId),
    workspace: new Types.ObjectId(workspaceId),
    ...(projectId ? { project: new Types.ObjectId(projectId) } : { project: { $exists: false } }),
  }
}

async function resolveConversation(workspaceId: string, userId: string, projectId: string | null) {
  const access = await getWorkspaceAccess(workspaceId, userId)
  if (!access.workspace) return { error: 'missing' as const }
  if (!access.role) return { error: 'forbidden' as const }
  if (projectId) {
    const project = await Project.findById(projectId).select('_id workspace')
    if (!project || project.workspace.toString() !== workspaceId) return { error: 'missing' as const }
  }
  return { workspace: access.workspace }
}

function conversationError(response: Parameters<RequestHandler>[1], error: 'missing' | 'forbidden') {
  return fail(response, error === 'forbidden' ? 403 : 404, error === 'forbidden' ? 'You do not have access to this conversation.' : 'Conversation was not found.')
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000
}

function positionFilter(position: { lastReadMessageAt?: Date; lastReadMessage?: Types.ObjectId } | null): Record<string, unknown>[] {
  if (!position?.lastReadMessageAt || !position.lastReadMessage) return [{ lastReadMessage: { $exists: false } }]
  return [
    { lastReadMessageAt: { $exists: false } },
    { lastReadMessageAt: { $lt: position.lastReadMessageAt } },
    { lastReadMessageAt: position.lastReadMessageAt, lastReadMessage: { $lt: position.lastReadMessage } },
  ]
}

function isPositionAfter(left: { lastReadMessageAt?: Date; lastReadMessage?: Types.ObjectId }, right: { lastReadMessageAt?: Date; lastReadMessage?: Types.ObjectId }): boolean {
  if (!left.lastReadMessageAt || !left.lastReadMessage) return false
  if (!right.lastReadMessageAt || !right.lastReadMessage) return true
  const timestampDifference = left.lastReadMessageAt.getTime() - right.lastReadMessageAt.getTime()
  if (timestampDifference !== 0) return timestampDifference > 0
  return left.lastReadMessage.toString() > right.lastReadMessage.toString()
}

async function countUnreadMessages(userId: string, workspaceId: string, projectId: string | null, position: { lastReadMessageAt?: Date; lastReadMessage?: Types.ObjectId } | null) {
  const filter: Record<string, unknown> = {
    workspace: new Types.ObjectId(workspaceId),
    ...(projectId ? { project: new Types.ObjectId(projectId) } : { project: { $exists: false } }),
    sender: { $ne: new Types.ObjectId(userId) },
    deletedAt: { $exists: false },
  }
  if (position?.lastReadMessageAt && position.lastReadMessage) {
    filter.$or = [
      { createdAt: { $gt: position.lastReadMessageAt } },
      { createdAt: position.lastReadMessageAt, _id: { $gt: position.lastReadMessage } },
    ]
  }
  return Message.countDocuments(filter as never)
}

async function publicReaders(
  workspaceId: Types.ObjectId,
  projectId: Types.ObjectId | null,
  memberIds: Types.ObjectId[],
  target?: { _id: Types.ObjectId; createdAt: Date },
): Promise<ReaderSummary[]> {
  const filter: Record<string, unknown> = {
    workspace: workspaceId,
    user: { $in: memberIds },
    lastReadMessage: { $exists: true },
    ...(projectId ? { project: projectId } : { project: { $exists: false } }),
  }
  if (target) {
    filter.$or = [
      { lastReadMessageAt: { $gt: target.createdAt } },
      { lastReadMessageAt: target.createdAt, lastReadMessage: { $gte: target._id } },
    ]
  }
  const readStates = await ConversationRead.find(filter as never).select('user lastReadMessage lastReadMessageAt lastReadAt').lean()
  if (readStates.length === 0) return []
  const users = await User.find({ _id: { $in: readStates.map((state) => state.user) } }).select('_id name avatar').lean()
  const userById = new Map(users.map((user) => [user._id.toString(), user]))
  return readStates.flatMap((state) => {
    const user = userById.get(state.user.toString())
    if (!user || !state.lastReadAt || !state.lastReadMessage || !state.lastReadMessageAt) return []
    return [{
      id: user._id.toString(),
      name: user.name,
      avatar: user.avatar ?? null,
      lastReadMessage: state.lastReadMessage.toString(),
      lastReadMessageAt: state.lastReadMessageAt.toISOString(),
      lastReadAt: state.lastReadAt.toISOString(),
    }]
  })
}

async function respondConversationReaders(workspaceId: string, projectId: string | null, userId: string, response: Parameters<RequestHandler>[1]) {
  const access = await resolveConversation(workspaceId, userId, projectId)
  if ('error' in access && access.error) return conversationError(response, access.error)
  const readers = await publicReaders(
    access.workspace._id,
    projectId ? new Types.ObjectId(projectId) : null,
    access.workspace.members.map((member) => member.user),
  )
  return response.status(200).json({ success: true, readers })
}

async function markConversationRead(workspaceId: string, projectId: string | null, request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) {
  if (!isObject(request.body) || Object.keys(request.body).some((key) => key !== 'messageId') || typeof request.body.messageId !== 'string') {
    return fail(response, 400, 'Provide a valid messageId.')
  }
  const messageId = routeId(request.body.messageId)
  if (!messageId) return fail(response, 400, 'Message ID is invalid.')

  const access = await resolveConversation(workspaceId, request.auth!.userId, projectId)
  if ('error' in access && access.error) return conversationError(response, access.error)
  const message = await Message.findById(messageId).select('_id workspace project sender createdAt deletedAt').lean()
  if (!message || !sameConversation(message, workspaceId, projectId) || message.deletedAt) {
    return fail(response, 404, 'Message was not found in this conversation.')
  }

  const userId = request.auth!.userId
  const target = { lastReadMessageAt: message.createdAt, lastReadMessage: message._id }
  const key = conversationFilter(userId, workspaceId, projectId)
  const current = await ConversationRead.findOne(key).select('lastReadMessage lastReadMessageAt lastReadAt')
  let persisted = current
  let changed = false

  if (!current || isPositionAfter(target, current)) {
    const filter = { ...key, ...(current ? { $or: positionFilter(current) } : {}) }
    try {
      persisted = await ConversationRead.findOneAndUpdate(
        filter,
        { $set: { lastReadMessage: target.lastReadMessage, lastReadMessageAt: target.lastReadMessageAt, lastReadAt: new Date() } },
        { new: true, upsert: !current, runValidators: true, setDefaultsOnInsert: true },
      ).select('lastReadMessage lastReadMessageAt lastReadAt')
      changed = Boolean(persisted)
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
      const latest = await ConversationRead.findOne(key).select('lastReadMessage lastReadMessageAt lastReadAt')
      if (latest && !isPositionAfter(target, latest)) persisted = latest
      else {
        persisted = await ConversationRead.findOneAndUpdate(
          { ...key, ...(latest ? { $or: positionFilter(latest) } : {}) },
          { $set: { lastReadMessage: target.lastReadMessage, lastReadMessageAt: target.lastReadMessageAt, lastReadAt: new Date() } },
          { new: true, runValidators: true },
        ).select('lastReadMessage lastReadMessageAt lastReadAt')
        changed = Boolean(persisted)
      }
    }
  }

  persisted ??= await ConversationRead.findOne(key).select('lastReadMessage lastReadMessageAt lastReadAt')
  if (!persisted?.lastReadMessage || !persisted.lastReadMessageAt || !persisted.lastReadAt) return fail(response, 500, 'Unable to update conversation read state.')
  const unreadCount = await countUnreadMessages(userId, workspaceId, projectId, persisted)
  const readerUser = await User.findById(userId).select('_id name avatar').lean()
  if (!readerUser) return fail(response, 401, 'Authenticated user was not found.')
  const reader = { id: readerUser._id.toString(), name: readerUser.name, avatar: readerUser.avatar ?? null }
  const readState = {
    reader,
    lastReadMessage: persisted.lastReadMessage.toString(),
    lastReadMessageAt: persisted.lastReadMessageAt.toISOString(),
    lastReadAt: persisted.lastReadAt.toISOString(),
  }
  if (changed) {
    publishMessageRead({ workspaceId, projectId, ...readState })
    publishUnreadCount(userId, { workspaceId, projectId, unreadCount })
  }
  return response.status(200).json({ success: true, readState, unreadCount })
}

export const markWorkspaceMessagesRead: RequestHandler = async (request, response) => {
  const workspaceId = routeId(request.params.workspaceId)
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')
  try {
    return await markConversationRead(workspaceId, null, request, response)
  } catch {
    return fail(response, 500, 'Unable to update conversation read state.')
  }
}

export const markProjectMessagesRead: RequestHandler = async (request, response) => {
  const projectId = routeId(request.params.projectId)
  if (!projectId) return fail(response, 400, 'Project ID is invalid.')
  try {
    const project = await Project.findById(projectId).select('workspace')
    if (!project) return fail(response, 404, 'Project was not found.')
    return await markConversationRead(project.workspace.toString(), projectId, request, response)
  } catch {
    return fail(response, 500, 'Unable to update conversation read state.')
  }
}

export const getWorkspaceConversationReaders: RequestHandler = async (request, response) => {
  const workspaceId = routeId(request.params.workspaceId)
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')
  try {
    return await respondConversationReaders(workspaceId, null, request.auth!.userId, response)
  } catch {
    return fail(response, 500, 'Unable to retrieve conversation readers.')
  }
}

export const getProjectConversationReaders: RequestHandler = async (request, response) => {
  const projectId = routeId(request.params.projectId)
  if (!projectId) return fail(response, 400, 'Project ID is invalid.')
  try {
    const project = await Project.findById(projectId).select('workspace')
    if (!project) return fail(response, 404, 'Project was not found.')
    return await respondConversationReaders(project.workspace.toString(), projectId, request.auth!.userId, response)
  } catch {
    return fail(response, 500, 'Unable to retrieve conversation readers.')
  }
}

export const getMessageReaders: RequestHandler = async (request, response) => {
  const messageId = routeId(request.params.messageId)
  if (!messageId) return fail(response, 400, 'Message ID is invalid.')
  try {
    const message = await Message.findById(messageId).select('_id workspace project createdAt').lean()
    if (!message) return fail(response, 404, 'Message was not found.')
    const access = await resolveConversation(message.workspace.toString(), request.auth!.userId, message.project?.toString() ?? null)
    if ('error' in access && access.error) return conversationError(response, access.error)
    const readers = await publicReaders(
      access.workspace._id,
      message.project ?? null,
      access.workspace.members.map((member) => member.user),
      { _id: message._id, createdAt: message.createdAt },
    )
    return response.status(200).json({ success: true, readers })
  } catch {
    return fail(response, 500, 'Unable to retrieve message readers.')
  }
}

export const getConversationUnreadCounts: RequestHandler = async (request, response) => {
  try {
    const userId = request.auth!.userId
    const userObjectId = new Types.ObjectId(userId)
    const workspaces = await Workspace.find({ 'members.user': userObjectId }).select('_id').lean()
    const workspaceIds = workspaces.map((workspace) => workspace._id)
    if (workspaceIds.length === 0) return response.status(200).json({ success: true, counts: [] })

    const projects = await Project.find({ workspace: { $in: workspaceIds } }).select('_id workspace').lean()
    const conversations: ConversationDescriptor[] = [
      ...workspaceIds.map((workspaceId) => ({ workspaceId, projectId: null })),
      ...projects.map((project) => ({ workspaceId: project.workspace, projectId: project._id })),
    ]
    const readStates = await ConversationRead.find({ user: userObjectId, workspace: { $in: workspaceIds } })
      .select('workspace project lastReadMessage lastReadMessageAt lastReadAt')
      .lean()
    const readByConversation = new Map(readStates.map((state) => [
      `${state.workspace.toString()}:${state.project?.toString() ?? ''}`,
      state,
    ]))
    const counts = conversations.map((conversation) => ({
      workspaceId: conversation.workspaceId.toString(),
      projectId: conversation.projectId?.toString() ?? null,
      unreadCount: 0,
    }))
    const filters: Record<string, unknown>[] = conversations.map((conversation) => {
      const readState = readByConversation.get(`${conversation.workspaceId.toString()}:${conversation.projectId?.toString() ?? ''}`)
      const filter: Record<string, unknown> = {
        workspace: conversation.workspaceId,
        ...(conversation.projectId ? { project: conversation.projectId } : { project: { $exists: false } }),
        sender: { $ne: userObjectId },
        deletedAt: { $exists: false },
      }
      if (readState?.lastReadMessageAt && readState.lastReadMessage) {
        filter.$or = [
          { createdAt: { $gt: readState.lastReadMessageAt } },
          { createdAt: readState.lastReadMessageAt, _id: { $gt: readState.lastReadMessage } },
        ]
      }
      return filter
    })
    const grouped = await Message.aggregate<{ _id: { workspace: Types.ObjectId; project: Types.ObjectId | null }; count: number }>([
      { $match: { $or: filters as never } },
      { $group: { _id: { workspace: '$workspace', project: { $ifNull: ['$project', null] } }, count: { $sum: 1 } } },
    ])
    const countByConversation = new Map(grouped.map((entry) => [`${entry._id.workspace.toString()}:${entry._id.project?.toString() ?? ''}`, entry.count]))
    for (const entry of counts) entry.unreadCount = countByConversation.get(`${entry.workspaceId}:${entry.projectId ?? ''}`) ?? 0
    return response.status(200).json({ success: true, counts })
  } catch {
    return fail(response, 500, 'Unable to retrieve conversation unread counts.')
  }
}
