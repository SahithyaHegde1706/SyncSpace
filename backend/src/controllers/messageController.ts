import type { RequestHandler } from 'express'
import mongoose, { Types } from 'mongoose'
import AttachmentUpload from '../models/AttachmentUpload.js'
import Message, { type MessageAttachment, type MessageDocument, type MessageFields } from '../models/Message.js'
import Project from '../models/Project.js'
import {
  publishMessageDeleted,
  publishMessageEvent,
  publishUnreadCountRefresh,
  publishUnreadMessageIncrement,
  getActiveConversationUserIds,
  type RealtimeMessagePayload,
} from '../realtime/socketServer.js'
import { recordActivity } from '../services/activityService.js'
import { getWorkspaceAccess } from '../services/workspaceAccess.js'
import { createAttachmentDeliveryUrl } from '../services/attachmentStorage.js'
import { cleanupDeletedMessageAttachments } from '../services/attachmentCleanup.js'

const defaultPageSize = 30
const maxPageSize = 100
const maxAttachments = 10
const maxContentLength = 5000
const allowedCreateFields = new Set(['content', 'attachmentIds', 'replyTo'])

type Input = Record<string, unknown>

interface PublicSender {
  _id: Types.ObjectId
  name: string
  avatar?: string
}

interface MessageResponseSource extends Omit<MessageFields, 'sender'> {
  _id: Types.ObjectId
  sender: Types.ObjectId | PublicSender | null
}

function fail(response: Parameters<RequestHandler>[1], status: number, message: string): void {
  response.status(status).json({ success: false, message })
}

function isObject(value: unknown): value is Input {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function routeId(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value) ? value : null
}

function publicMessage(source: MessageResponseSource) {
  const populatedSender = source.sender && typeof source.sender === 'object' && 'name' in source.sender
    ? source.sender as PublicSender
    : null
  const isDeleted = Boolean(source.deletedAt)

  return {
    id: source._id.toString(),
    workspace: source.workspace.toString(),
    project: source.project?.toString() ?? null,
    sender: populatedSender
      ? { id: populatedSender._id.toString(), name: populatedSender.name, avatar: populatedSender.avatar ?? null }
      : null,
    content: isDeleted ? null : source.content ?? null,
    replyTo: source.replyTo?.toString() ?? null,
    attachments: isDeleted ? [] : source.attachments.map((attachment) => ({
      url: attachment.assetId && attachment.resourceType
        ? (() => {
          try {
            return createAttachmentDeliveryUrl(attachment.assetId!, attachment.resourceType!, attachment.format ?? attachment.fileName.split('.').pop()?.toLowerCase() ?? '')
          } catch {
            // Authenticated Cloudinary assets must never fall back to their stored
            // provider URL when signing fails; that URL may be stale or unsigned.
            return null
          }
        })()
        : attachment.url,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
    })),
    editedAt: source.editedAt?.toISOString() ?? null,
    deletedAt: source.deletedAt?.toISOString() ?? null,
    createdAt: source.createdAt.toISOString(),
    updatedAt: source.updatedAt.toISOString(),
  }
}

function validationFailure(error: unknown): boolean {
  return error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError
}

function parseCreateBody(body: unknown): { ok: true; content?: string; attachmentIds: string[]; replyTo?: string } | { ok: false; message: string } {
  if (!isObject(body)) return { ok: false, message: 'Request body must be an object.' }
  if (Object.keys(body).some((key) => !allowedCreateFields.has(key))) {
    return { ok: false, message: 'Only content, attachmentIds, and replyTo can be provided.' }
  }

  let content: string | undefined
  if (body.content !== undefined) {
    if (typeof body.content !== 'string') return { ok: false, message: 'Message content must be a string.' }
    content = body.content.trim()
    if (content.length > maxContentLength) return { ok: false, message: `Message content cannot exceed ${maxContentLength} characters.` }
    if (!content) content = undefined
  }

  const attachmentIds: string[] = []
  if (body.attachmentIds !== undefined) {
    if (!Array.isArray(body.attachmentIds) || body.attachmentIds.length > maxAttachments
      || body.attachmentIds.some((value) => typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value))) {
      return { ok: false, message: `attachmentIds must contain at most ${maxAttachments} valid upload IDs.` }
    }
    attachmentIds.push(...body.attachmentIds as string[])
    if (new Set(attachmentIds).size !== attachmentIds.length) return { ok: false, message: 'Duplicate attachments are not allowed.' }
  }

  if (!content && attachmentIds.length === 0) return { ok: false, message: 'A message must contain text or at least one attachment.' }

  let replyTo: string | undefined
  if (body.replyTo !== undefined && body.replyTo !== null) {
    if (typeof body.replyTo !== 'string' || !mongoose.isObjectIdOrHexString(body.replyTo)) {
      return { ok: false, message: 'Reply target ID is invalid.' }
    }
    replyTo = body.replyTo
  }

  return { ok: true, content, attachmentIds, replyTo }
}

async function verifyReplyTarget(replyTo: string | undefined, workspaceId: string, projectId?: string): Promise<boolean> {
  if (!replyTo) return true
  const parent = await Message.findById(replyTo).select('workspace project').lean()
  return Boolean(
    parent &&
    parent.workspace.toString() === workspaceId &&
    (parent.project?.toString() ?? null) === (projectId ?? null),
  )
}

async function resolveWorkspaceConversation(workspaceId: string, userId: string) {
  const access = await getWorkspaceAccess(workspaceId, userId)
  if (!access.workspace) return { error: 'missing' as const }
  if (!access.role) return { error: 'forbidden' as const }
  return { workspace: access.workspace }
}

async function resolveProjectConversation(projectId: string, userId: string) {
  const project = await Project.findById(projectId).select('_id workspace name')
  if (!project) return { error: 'missing-project' as const }
  const access = await getWorkspaceAccess(project.workspace.toString(), userId)
  if (!access.workspace) return { error: 'missing-workspace' as const }
  if (!access.role) return { error: 'forbidden' as const }
  return { project, workspace: access.workspace }
}

function conversationFailure(response: Parameters<RequestHandler>[1], error: string): void {
  if (error === 'forbidden') fail(response, 403, 'You do not have access to this workspace.')
  else fail(response, 404, error === 'missing-project' ? 'Project was not found.' : 'Workspace was not found.')
}

async function sendMessage(
  userId: string,
  workspaceId: string,
  projectId: string | undefined,
  body: unknown,
  response: Parameters<RequestHandler>[1],
  memberIds: string[],
  conversationName: string,
) {
  const parsed = parseCreateBody(body)
  if (!parsed.ok) return fail(response, 400, parsed.message)
  if (!await verifyReplyTarget(parsed.replyTo, workspaceId, projectId)) {
    return fail(response, 400, 'Reply target must belong to this conversation.')
  }

  const uploadIds = parsed.attachmentIds.map((id) => new Types.ObjectId(id))
  const uploadedAttachments = uploadIds.length ? await AttachmentUpload.find({
    _id: { $in: uploadIds },
    user: userId,
    workspace: workspaceId,
    ...(projectId ? { project: projectId } : { project: { $exists: false } }),
    status: 'pending',
    expiresAt: { $gt: new Date() },
  }) : []
  if (uploadedAttachments.length !== uploadIds.length) {
    return fail(response, 400, 'One or more attachments are expired or do not belong to this conversation.')
  }
  const attachmentById = new Map(uploadedAttachments.map((attachment) => [attachment._id.toString(), attachment]))
  const attachments: MessageAttachment[] = uploadIds.map((id) => {
    const attachment = attachmentById.get(id.toString())!
    return {
      uploadId: attachment._id,
      assetId: attachment.publicId,
      resourceType: attachment.resourceType,
      format: attachment.format,
      url: attachment.url,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
    }
  })

  const message = new Message({
    workspace: new Types.ObjectId(workspaceId),
    ...(projectId ? { project: new Types.ObjectId(projectId) } : {}),
    sender: new Types.ObjectId(userId),
    ...(parsed.content ? { content: parsed.content } : {}),
    ...(parsed.replyTo ? { replyTo: new Types.ObjectId(parsed.replyTo) } : {}),
    attachments,
  })
  if (uploadIds.length) {
    const reservation = await AttachmentUpload.updateMany(
      {
        _id: { $in: uploadIds },
        user: userId,
        workspace: workspaceId,
        ...(projectId ? { project: projectId } : { project: { $exists: false } }),
        status: 'pending',
        expiresAt: { $gt: new Date() },
      },
      { $set: { status: 'attached', message: message._id } },
    )
    if (reservation.modifiedCount !== uploadIds.length) {
      await AttachmentUpload.updateMany(
        { _id: { $in: uploadIds }, status: 'attached', message: message._id },
        { $set: { status: 'pending' }, $unset: { message: 1 } },
      ).catch(() => undefined)
      return fail(response, 409, 'One or more attachments are already being used.')
    }
  }
  try {
    await message.save()
  } catch (error) {
    if (uploadIds.length) {
      await AttachmentUpload.updateMany(
        { _id: { $in: uploadIds }, status: 'attached', message: message._id },
        { $set: { status: 'pending' }, $unset: { message: 1 } },
      ).catch(() => undefined)
    }
    throw error
  }
  if (uploadIds.length) {
    await AttachmentUpload.deleteMany({ _id: { $in: uploadIds }, status: 'attached', message: message._id }).catch(() => undefined)
  }
  await message.populate('sender', 'name avatar')
  const safeMessage = publicMessage(message as unknown as MessageResponseSource) as RealtimeMessagePayload
  publishMessageEvent('message:new', safeMessage)
  publishUnreadMessageIncrement(memberIds, userId, workspaceId, projectId ?? null, safeMessage.id)
  const preview = safeMessage.content?.replace(/\s+/g, ' ').trim().slice(0, 90) || (safeMessage.attachments.length ? 'Shared an attachment' : 'Sent a message')
  const activeRecipients = new Set(getActiveConversationUserIds(workspaceId, projectId ?? null))
  const replySenderId = parsed.replyTo
    ? await Message.findById(parsed.replyTo).select('sender').lean()
      .then((parent) => parent?.sender?.toString())
      .catch(() => undefined)
    : undefined
  const canNotifyReply = Boolean(replySenderId && replySenderId !== userId && memberIds.includes(replySenderId) && !activeRecipients.has(replySenderId))
  const otherRecipients = memberIds.filter((recipientId) => recipientId !== userId
    && recipientId !== replySenderId && !activeRecipients.has(recipientId))
  if (canNotifyReply && replySenderId) {
    await recordActivity({
      actorId: userId,
      recipientIds: [replySenderId],
      workspaceId,
      ...(projectId ? { projectId } : {}),
      type: 'message:reply',
      message: `Replied to your message in ${conversationName}: ${preview}`.slice(0, 220),
      sourceId: safeMessage.id,
    })
  }
  await recordActivity({
    actorId: userId,
    recipientIds: otherRecipients,
    workspaceId,
    ...(projectId ? { projectId } : {}),
    type: 'message:received',
    message: `New message in ${conversationName}: ${preview}`.slice(0, 220),
    sourceId: safeMessage.id,
  })
  return response.status(201).json({ success: true, message: safeMessage })
}

export const sendWorkspaceMessage: RequestHandler = async (request, response) => {
  const workspaceId = routeId(request.params.workspaceId)
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')
  try {
    const access = await resolveWorkspaceConversation(workspaceId, request.auth!.userId)
    if ('error' in access && access.error) return conversationFailure(response, access.error)
    return await sendMessage(request.auth!.userId, workspaceId, undefined, request.body, response, access.workspace.members.map((member) => member.user.toString()), `${access.workspace.name} general conversation`)
  } catch (error) {
    if (validationFailure(error)) return fail(response, 400, 'Message data is invalid.')
    return fail(response, 500, 'Unable to send the message.')
  }
}

export const sendProjectMessage: RequestHandler = async (request, response) => {
  const projectId = routeId(request.params.projectId)
  if (!projectId) return fail(response, 400, 'Project ID is invalid.')
  try {
    const access = await resolveProjectConversation(projectId, request.auth!.userId)
    if ('error' in access && access.error) return conversationFailure(response, access.error)
    return await sendMessage(request.auth!.userId, access.workspace.id, projectId, request.body, response, access.workspace.members.map((member) => member.user.toString()), `${access.project.name} conversation`)
  } catch (error) {
    if (validationFailure(error)) return fail(response, 400, 'Message data is invalid.')
    return fail(response, 500, 'Unable to send the message.')
  }
}

function parsePageSize(value: unknown): number | null {
  if (value === undefined) return defaultPageSize
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const parsed = Number(value)
  return parsed >= 1 && parsed <= maxPageSize ? parsed : null
}

function parseCursor(value: unknown): { createdAt: Date; id: string } | null | false {
  if (value === undefined) return null
  if (typeof value !== 'string' || value.length > 100) return false
  try {
    const decoded = Buffer.from(value, 'base64url').toString('utf8')
    const [milliseconds, id, ...rest] = decoded.split(':')
    if (rest.length || !/^\d{1,16}$/.test(milliseconds ?? '') || !mongoose.isObjectIdOrHexString(id ?? '')) return false
    const createdAt = new Date(Number(milliseconds))
    if (Number.isNaN(createdAt.getTime())) return false
    return { createdAt, id: id! }
  } catch {
    return false
  }
}

function makeCursor(message: { _id: Types.ObjectId; createdAt: Date }): string {
  return Buffer.from(`${message.createdAt.getTime()}:${message._id.toString()}`).toString('base64url')
}

async function fetchMessages(
  workspaceId: string,
  projectId: string | undefined,
  request: Parameters<RequestHandler>[0],
  response: Parameters<RequestHandler>[1],
) {
  const limit = parsePageSize(request.query.limit)
  if (limit === null) return fail(response, 400, `Page size must be between 1 and ${maxPageSize}.`)
  const cursor = parseCursor(request.query.before)
  if (cursor === false) return fail(response, 400, 'Message pagination cursor is invalid.')

  const filter: Record<string, unknown> = {
    workspace: new Types.ObjectId(workspaceId),
    ...(projectId ? { project: new Types.ObjectId(projectId) } : { project: { $exists: false } }),
  }
  if (cursor) {
    filter.$or = [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } },
    ]
  }

  const results = await Message.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .populate('sender', 'name avatar')
    .lean()
  const hasMore = results.length > limit
  const selected = results.slice(0, limit)
  const nextCursor = hasMore && selected.length ? makeCursor(selected[selected.length - 1]!) : null
  const messages = selected.reverse().map((message) => publicMessage(message as unknown as MessageResponseSource))
  return response.status(200).json({
    success: true,
    messages,
    pagination: { limit, hasMore, nextCursor },
  })
}

export const listWorkspaceMessages: RequestHandler = async (request, response) => {
  const workspaceId = routeId(request.params.workspaceId)
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')
  try {
    const access = await resolveWorkspaceConversation(workspaceId, request.auth!.userId)
    if ('error' in access && access.error) return conversationFailure(response, access.error)
    return await fetchMessages(workspaceId, undefined, request, response)
  } catch {
    return fail(response, 500, 'Unable to retrieve messages.')
  }
}

export const listProjectMessages: RequestHandler = async (request, response) => {
  const projectId = routeId(request.params.projectId)
  if (!projectId) return fail(response, 400, 'Project ID is invalid.')
  try {
    const access = await resolveProjectConversation(projectId, request.auth!.userId)
    if ('error' in access && access.error) return conversationFailure(response, access.error)
    return await fetchMessages(access.workspace.id, projectId, request, response)
  } catch {
    return fail(response, 500, 'Unable to retrieve messages.')
  }
}

async function getAccessibleMessage(messageId: string, userId: string) {
  const message = await Message.findById(messageId)
  if (!message) return { error: 'missing' as const }
  const access = await getWorkspaceAccess(message.workspace.toString(), userId)
  if (!access.workspace || !access.role) return { error: 'missing' as const }
  return { message, workspace: access.workspace }
}

export const editMessage: RequestHandler = async (request, response) => {
  const messageId = routeId(request.params.messageId)
  if (!messageId) return fail(response, 400, 'Message ID is invalid.')
  if (!isObject(request.body) || Object.keys(request.body).some((key) => key !== 'content')) {
    return fail(response, 400, 'Only message content can be edited.')
  }
  if (typeof request.body.content !== 'string') return fail(response, 400, 'Message content must be a string.')
  const content = request.body.content.trim()
  if (content.length > maxContentLength) return fail(response, 400, `Message content cannot exceed ${maxContentLength} characters.`)

  try {
    const access = await getAccessibleMessage(messageId, request.auth!.userId)
    if ('error' in access) return fail(response, 404, 'Message was not found.')
    const message: MessageDocument = access.message
    if (message.sender.toString() !== request.auth!.userId) return fail(response, 403, 'You can only edit your own messages.')
    if (message.deletedAt) return fail(response, 409, 'Deleted messages cannot be edited.')
    if (!content && message.attachments.length === 0) return fail(response, 400, 'Message content cannot be empty.')
    message.content = content || undefined
    message.editedAt = new Date()
    await message.save()
    await message.populate('sender', 'name avatar')
    const safeMessage = publicMessage(message as unknown as MessageResponseSource) as RealtimeMessagePayload
    publishMessageEvent('message:updated', safeMessage)
    return response.status(200).json({ success: true, message: safeMessage })
  } catch (error) {
    if (validationFailure(error)) return fail(response, 400, 'Message data is invalid.')
    return fail(response, 500, 'Unable to edit the message.')
  }
}

export const deleteMessage: RequestHandler = async (request, response) => {
  const messageId = routeId(request.params.messageId)
  if (!messageId) return fail(response, 400, 'Message ID is invalid.')
  try {
    const access = await getAccessibleMessage(messageId, request.auth!.userId)
    if ('error' in access) return fail(response, 404, 'Message was not found.')
    const message: MessageDocument = access.message
    if (message.sender.toString() !== request.auth!.userId) return fail(response, 403, 'You can only delete your own messages.')
    if (message.deletedAt) return fail(response, 409, 'Message has already been deleted.')
    message.deletedAt = new Date()
    await message.save()
    await cleanupDeletedMessageAttachments(message._id.toString())
    await message.populate('sender', 'name avatar')
    const safeMessage = publicMessage(message as unknown as MessageResponseSource) as RealtimeMessagePayload
    publishMessageDeleted({
      messageId: safeMessage.id,
      workspaceId: safeMessage.workspace,
      projectId: safeMessage.project,
      deletedAt: safeMessage.deletedAt!,
    })
    publishUnreadCountRefresh(
      access.workspace.members.map((member) => member.user.toString()),
      safeMessage.workspace,
      safeMessage.project,
    )
    return response.status(200).json({ success: true, message: safeMessage })
  } catch (error) {
    if (validationFailure(error)) return fail(response, 400, 'Message data is invalid.')
    return fail(response, 500, 'Unable to delete the message.')
  }
}
