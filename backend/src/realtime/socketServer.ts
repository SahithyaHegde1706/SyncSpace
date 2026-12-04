import type { Server as HttpServer } from 'node:http'
import jwt from 'jsonwebtoken'
import { Server, type Socket } from 'socket.io'
import Project from '../models/Project.js'
import User from '../models/User.js'
import { getWorkspaceAccess } from '../services/workspaceAccess.js'

export interface RealtimeServerToClientEvents {
  'socket:error': (payload: { message: string }) => void
  'workspace:accessRevoked': (payload: { workspaceId: string }) => void
  'presence:initial': (payload: { workspaceId: string; userIds: string[] }) => void
  'presence:online': (payload: { workspaceId: string; userId: string; name: string }) => void
  'presence:offline': (payload: { workspaceId: string; userId: string }) => void
  'typing:start': (payload: { workspaceId: string; projectId: string | null; userId: string; name: string }) => void
  'typing:stop': (payload: { workspaceId: string; projectId: string | null; userId: string }) => void
  'task:created': (payload: TaskEventPayload) => void
  'task:updated': (payload: TaskEventPayload) => void
  'task:deleted': (payload: { taskId: string; projectId: string; workspaceId: string }) => void
  'task:statusChanged': (payload: TaskEventPayload) => void
  'task:assigned': (payload: TaskEventPayload) => void
  'workspace:created': (payload: { workspace: unknown }) => void
  'workspace:updated': (payload: { workspaceId: string; workspace?: unknown }) => void
  'workspace:memberAdded': (payload: { workspaceId: string; userId: string; role: string }) => void
  'workspace:memberRemoved': (payload: { workspaceId: string; userId: string }) => void
  'workspace:roleChanged': (payload: { workspaceId: string; userId: string; role: string }) => void
  'workspace:ownershipTransferred': (payload: { workspaceId: string; previousOwnerId: string; newOwnerId: string }) => void
  'project:created': (payload: { workspaceId: string; project: unknown }) => void
  'project:updated': (payload: { workspaceId: string; project: unknown }) => void
  'project:deleted': (payload: { workspaceId: string; projectId: string }) => void
  'notification:new': (payload: { notification: unknown }) => void
  'notification:read': (payload: { notificationId: string; readAt: string }) => void
  'notification:readAll': (payload: { readAt: string }) => void
  'message:new': (payload: { message: RealtimeMessagePayload }) => void
  'message:updated': (payload: { message: RealtimeMessagePayload }) => void
  'message:deleted': (payload: MessageDeletedPayload) => void
  'message:read': (payload: MessageReadPayload) => void
  'conversation:unreadCountUpdated': (payload: ConversationUnreadCountPayload) => void
}

export interface RealtimeMessagePayload {
  id: string
  workspace: string
  project: string | null
  sender: { id: string; name: string; avatar: string | null } | null
  content: string | null
  replyTo: string | null
  attachments: Array<{ url: string | null; fileName: string; mimeType: string; sizeBytes: number }>
  editedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface MessageDeletedPayload {
  messageId: string
  workspaceId: string
  projectId: string | null
  deletedAt: string
}

export interface MessageReadPayload {
  workspaceId: string
  projectId: string | null
  reader: { id: string; name: string; avatar: string | null }
  lastReadMessage: string
  lastReadMessageAt: string
  lastReadAt: string
}

export interface ConversationUnreadCountPayload {
  workspaceId: string
  projectId: string | null
  unreadCount?: number
  incrementBy?: number
  messageId?: string
  refresh?: boolean
}

export interface TaskEventPayload {
  task: unknown
  taskId: string
  projectId: string
  workspaceId: string
}

export interface RealtimeClientToServerEvents {
  'workspace:join': (payload: { workspaceId: string }, ack?: (result: { success: boolean; message?: string }) => void) => void
  'workspace:leave': (payload: { workspaceId: string }) => void
  'project:join': (payload: { projectId: string }, ack?: (result: { success: boolean; message?: string }) => void) => void
  'project:leave': (payload: { projectId: string }) => void
  'typing:start': (payload: { workspaceId: string; projectId?: string }) => void
  'typing:stop': (payload: { workspaceId: string; projectId?: string }) => void
  'conversation:watch': (payload: { workspaceId: string; projectId?: string }) => void
  'conversation:unwatch': (payload: { workspaceId: string; projectId?: string }) => void
}

interface SocketData {
  userId: string
  name: string
  tokenExpiresAt: number
  authExpiryTimer?: NodeJS.Timeout
  workspaceIds: Set<string>
  projectWorkspaceIds: Map<string, string>
  typingContexts: Map<string, { workspaceId: string; projectId: string | null }>
  activeConversations: Set<string>
  lastTypingStartAt: number
}

export type RealtimeSocket = Socket<RealtimeClientToServerEvents, RealtimeServerToClientEvents, Record<string, never>, SocketData>
export type RealtimeIO = Server<RealtimeClientToServerEvents, RealtimeServerToClientEvents, Record<string, never>, SocketData>

const workspaceRoom = (id: string) => `workspace:${id}`
const projectRoom = (id: string) => `project:${id}`
const userRoom = (id: string) => `user:${id}`
const conversationKey = (workspaceId: string, projectId: string | null) => `${workspaceId}:${projectId ?? ''}`
const objectIdPattern = /^[a-f\d]{24}$/i
let io: RealtimeIO | null = null
// Process-local by design; multiple app instances need a Socket.IO adapter and shared presence store.
const workspacePresence = new Map<string, Map<string, Set<string>>>()

function fail(socket: RealtimeSocket, ack?: (result: { success: boolean; message?: string }) => void, message = 'You do not have access to this room.') {
  socket.emit('socket:error', { message })
  ack?.({ success: false, message })
}

function addPresence(socket: RealtimeSocket, workspaceId: string) {
  let users = workspacePresence.get(workspaceId)
  if (!users) { users = new Map(); workspacePresence.set(workspaceId, users) }
  let sockets = users.get(socket.data.userId)
  const wasOnline = Boolean(sockets?.size)
  if (!sockets) { sockets = new Set(); users.set(socket.data.userId, sockets) }
  sockets.add(socket.id)
  if (!wasOnline) socket.to(workspaceRoom(workspaceId)).emit('presence:online', { workspaceId, userId: socket.data.userId, name: socket.data.name })
}

function removePresence(socket: RealtimeSocket, workspaceId: string) {
  const users = workspacePresence.get(workspaceId)
  const sockets = users?.get(socket.data.userId)
  if (!users || !sockets) return
  sockets.delete(socket.id)
  if (sockets.size === 0) {
    users.delete(socket.data.userId)
    socket.to(workspaceRoom(workspaceId)).emit('presence:offline', { workspaceId, userId: socket.data.userId })
  }
  if (users.size === 0) workspacePresence.delete(workspaceId)
}

function leaveWorkspace(socket: RealtimeSocket, id: string) {
  const hasWorkspace = socket.data.workspaceIds.has(id)
  socket.data.workspaceIds.delete(id)
  for (const key of socket.data.activeConversations) if (key.startsWith(`${id}:`)) socket.data.activeConversations.delete(key)
  socket.leave(workspaceRoom(id))
  if (hasWorkspace) removePresence(socket, id)
  for (const [projectId, workspaceId] of socket.data.projectWorkspaceIds) {
    if (workspaceId === id) {
      socket.leave(projectRoom(projectId))
      socket.data.projectWorkspaceIds.delete(projectId)
    }
  }
  for (const [key, context] of socket.data.typingContexts) if (context.workspaceId === id) emitTypingStop(socket, key, context)
}

async function authorizeProject(projectId: string, userId: string) {
  if (!objectIdPattern.test(projectId)) return null
  const project = await Project.findById(projectId).select('_id workspace')
  if (!project) return null
  const access = await getWorkspaceAccess(project.workspace.toString(), userId)
  return access.role ? { project, workspaceId: project.workspace.toString() } : null
}

function emitTypingStop(socket: RealtimeSocket, contextKey: string, context: { workspaceId: string; projectId: string | null }) {
  socket.data.typingContexts.delete(contextKey)
  const room = context.projectId ? projectRoom(context.projectId) : workspaceRoom(context.workspaceId)
  socket.to(room).emit('typing:stop', { workspaceId: context.workspaceId, projectId: context.projectId, userId: socket.data.userId })
}

function handleTyping(socket: RealtimeSocket, action: 'start' | 'stop', input: unknown) {
  if (typeof input !== 'object' || !input || !('workspaceId' in input) || typeof input.workspaceId !== 'string') return
  const workspaceId = input.workspaceId
  const rawProjectId = 'projectId' in input ? input.projectId : undefined
  if (rawProjectId !== undefined && (typeof rawProjectId !== 'string' || !objectIdPattern.test(rawProjectId))) return
  const projectId = typeof rawProjectId === 'string' ? rawProjectId : null
  if (!objectIdPattern.test(workspaceId)) return
  const key = projectId ? `project:${projectId}` : `workspace:${workspaceId}`
  if (action === 'start') {
    if (!socket.data.typingContexts.has(key) && socket.data.typingContexts.size >= 10) return
    if (Date.now() - socket.data.lastTypingStartAt < 900) return
    socket.data.lastTypingStartAt = Date.now()
  }
  void (async () => {
    if (!socket.data.workspaceIds.has(workspaceId)) return
    if (projectId) {
      const access = await authorizeProject(projectId, socket.data.userId)
      if (!access || access.workspaceId !== workspaceId || !socket.data.projectWorkspaceIds.has(projectId)) return
    }
    const context = { workspaceId, projectId }
    if (action === 'start') {
      socket.data.typingContexts.set(key, context)
      const room = projectId ? projectRoom(projectId) : workspaceRoom(workspaceId)
      socket.to(room).emit('typing:start', { ...context, userId: socket.data.userId, name: socket.data.name })
    } else if (socket.data.typingContexts.has(key)) emitTypingStop(socket, key, context)
  })().catch(() => fail(socket, undefined, 'Unable to update typing status.'))
}

function disconnectAtTokenExpiry(socket: RealtimeSocket): void {
  const remaining = socket.data.tokenExpiresAt * 1000 - Date.now()
  if (remaining <= 0) {
    socket.emit('socket:error', { message: 'Authentication token expired.' })
    socket.disconnect(true)
    return
  }
  // Node timers have a signed 32-bit delay limit; reschedule for unusually long JWT lifetimes.
  socket.data.authExpiryTimer = setTimeout(() => disconnectAtTokenExpiry(socket), Math.min(remaining, 2_147_000_000))
  socket.data.authExpiryTimer.unref()
}

export function initializeSocketServer(httpServer: HttpServer): RealtimeIO {
  const frontendOrigin = process.env.FRONTEND_URL ?? 'http://localhost:5173'
  const server: RealtimeIO = new Server(httpServer, { cors: { origin: frontendOrigin, methods: ['GET', 'POST'] } })
  io = server

  server.use(async (socket, next) => {
    const secret = process.env.JWT_SECRET
    const token = socket.handshake.auth?.token
    if (!secret) return next(new Error('Realtime authentication service is not configured.'))
    if (typeof token !== 'string' || token.length < 1) return next(new Error('Authentication required.'))
    try {
      const payload = jwt.verify(token, secret, { algorithms: ['HS256'] })
      if (typeof payload !== 'object' || typeof payload.userId !== 'string' || !objectIdPattern.test(payload.userId) || typeof payload.exp !== 'number' || payload.exp <= Date.now() / 1000) {
        return next(new Error('Invalid authentication token.'))
      }
      const user = await User.findById(payload.userId).select('_id name')
      if (!user) return next(new Error('Invalid authentication session.'))
      const typed = socket as RealtimeSocket
      typed.data.userId = user.id
      typed.data.name = user.name
      typed.data.tokenExpiresAt = payload.exp
      typed.data.workspaceIds = new Set()
      typed.data.projectWorkspaceIds = new Map()
      typed.data.typingContexts = new Map()
      typed.data.activeConversations = new Set()
      typed.data.lastTypingStartAt = 0
      next()
    } catch {
      next(new Error('Invalid authentication token.'))
    }
  })

  server.on('connection', (rawSocket) => {
    const socket = rawSocket as RealtimeSocket
    disconnectAtTokenExpiry(socket)
    socket.join(userRoom(socket.data.userId))

    socket.on('workspace:join', (payload, ack) => {
      void (async () => {
        const id = payload?.workspaceId
        if (typeof id !== 'string' || !objectIdPattern.test(id)) return fail(socket, ack, 'Invalid workspace ID.')
        const access = await getWorkspaceAccess(id, socket.data.userId)
        if (!access.role) return fail(socket, ack)
        socket.join(workspaceRoom(id))
        socket.data.workspaceIds.add(id)
        addPresence(socket, id)
        const onlineUsers = [...(workspacePresence.get(id)?.keys() ?? [])]
        socket.emit('presence:initial', { workspaceId: id, userIds: onlineUsers })
        ack?.({ success: true })
      })().catch(() => fail(socket, ack, 'Unable to join this workspace.'))
    })

    socket.on('workspace:leave', (payload) => {
      if (payload?.workspaceId) leaveWorkspace(socket, payload.workspaceId)
    })

    socket.on('project:join', (payload, ack) => {
      void (async () => {
        const id = payload?.projectId
        if (typeof id !== 'string' || !objectIdPattern.test(id)) return fail(socket, ack, 'Invalid project ID.')
        const access = await authorizeProject(id, socket.data.userId)
        if (!access) return fail(socket, ack)
        socket.join(projectRoom(id))
        socket.data.projectWorkspaceIds.set(id, access.workspaceId)
        ack?.({ success: true })
      })().catch(() => fail(socket, ack, 'Unable to join this project.'))
    })

    socket.on('project:leave', (payload) => {
      if (!payload?.projectId) return
      const workspaceId = socket.data.projectWorkspaceIds.get(payload.projectId)
      socket.leave(projectRoom(payload.projectId))
      socket.data.projectWorkspaceIds.delete(payload.projectId)
      if (workspaceId) socket.data.activeConversations.delete(conversationKey(workspaceId, payload.projectId))
      for (const [key, context] of socket.data.typingContexts) if (context.projectId === payload.projectId) emitTypingStop(socket, key, context)
    })

    socket.on('conversation:watch', (payload) => {
      void (async () => {
        if (!payload || typeof payload.workspaceId !== 'string' || !objectIdPattern.test(payload.workspaceId)
          || (payload.projectId !== undefined && (typeof payload.projectId !== 'string' || !objectIdPattern.test(payload.projectId)))) return
        const access = await getWorkspaceAccess(payload.workspaceId, socket.data.userId)
        if (!access.role) return fail(socket)
        if (payload.projectId) {
          const project = await Project.findById(payload.projectId).select('_id workspace').lean()
          if (!project || project.workspace.toString() !== payload.workspaceId) return fail(socket)
        }
        socket.data.activeConversations.add(conversationKey(payload.workspaceId, payload.projectId ?? null))
      })().catch(() => fail(socket, undefined, 'Unable to watch this conversation.'))
    })

    socket.on('conversation:unwatch', (payload) => {
      if (!payload || typeof payload.workspaceId !== 'string' || !objectIdPattern.test(payload.workspaceId)
        || (payload.projectId !== undefined && (typeof payload.projectId !== 'string' || !objectIdPattern.test(payload.projectId)))) return
      socket.data.activeConversations.delete(conversationKey(payload.workspaceId, payload.projectId ?? null))
    })

    socket.on('typing:start', (payload) => handleTyping(socket, 'start', payload))
    socket.on('typing:stop', (payload) => handleTyping(socket, 'stop', payload))

    socket.on('disconnect', () => {
      if (socket.data.authExpiryTimer) clearTimeout(socket.data.authExpiryTimer)
      for (const workspaceId of [...socket.data.workspaceIds]) leaveWorkspace(socket, workspaceId)
      for (const [key, context] of socket.data.typingContexts) emitTypingStop(socket, key, context)
    })
  })
  return server
}

export function getRealtimeServer(): RealtimeIO | null { return io }
export const workspaceRoomName = workspaceRoom
export const projectRoomName = projectRoom

export async function revokeWorkspaceSocketAccess(workspaceId: string, userId: string): Promise<void> {
  if (!io) return
  // The current deployment is single-process. Evict local sockets synchronously so there
  // is no extra fetchSockets round trip after the membership write has committed.
  for (const rawSocket of io.sockets.sockets.values()) {
    const socket = rawSocket as RealtimeSocket
    const hasWorkspaceRoom = socket.data.workspaceIds.has(workspaceId)
    const hasProjectRoom = [...socket.data.projectWorkspaceIds.values()].includes(workspaceId)
    if (socket.data.userId !== userId || (!hasWorkspaceRoom && !hasProjectRoom)) continue
    leaveWorkspace(socket, workspaceId)
    socket.emit('workspace:accessRevoked', { workspaceId })
  }
}

export function publishTaskEvent(event: 'task:created' | 'task:updated' | 'task:statusChanged' | 'task:assigned', payload: TaskEventPayload): void {
  io?.to(projectRoom(payload.projectId)).emit(event, payload)
}

export function publishTaskDeleted(payload: { taskId: string; projectId: string; workspaceId: string }): void {
  io?.to(projectRoom(payload.projectId)).emit('task:deleted', payload)
}

export function publishWorkspaceEvent(
  roomId: string,
  event: 'workspace:memberAdded' | 'workspace:memberRemoved' | 'workspace:roleChanged' | 'workspace:ownershipTransferred',
  payload: { workspaceId: string; userId?: string; role?: string; previousOwnerId?: string; newOwnerId?: string },
): void {
  const target = io?.to(workspaceRoom(roomId))
  if (!target) return
  if (event === 'workspace:memberAdded' && typeof payload.userId === 'string' && typeof payload.role === 'string') target.emit(event, { workspaceId: roomId, userId: payload.userId, role: payload.role })
  else if (event === 'workspace:memberRemoved' && typeof payload.userId === 'string') target.emit(event, { workspaceId: roomId, userId: payload.userId })
  else if (event === 'workspace:roleChanged' && typeof payload.userId === 'string' && typeof payload.role === 'string') target.emit(event, { workspaceId: roomId, userId: payload.userId, role: payload.role })
  else if (event === 'workspace:ownershipTransferred' && typeof payload.previousOwnerId === 'string' && typeof payload.newOwnerId === 'string') target.emit(event, { workspaceId: roomId, previousOwnerId: payload.previousOwnerId, newOwnerId: payload.newOwnerId })
}

export function publishProjectEvent(event: 'project:created' | 'project:updated' | 'project:deleted', workspaceId: string, payload: Record<string, unknown>): void {
  io?.to(workspaceRoom(workspaceId)).emit(event, { workspaceId, ...payload } as never)
}

export function publishUserEvent(userId: string, event: 'notification:new' | 'notification:read' | 'notification:readAll', payload: { notification?: unknown; notificationId?: string; readAt?: string }): void {
  const target = io?.to(userRoom(userId))
  if (!target) return
  if (event === 'notification:new' && payload.notification !== undefined) target.emit(event, { notification: payload.notification })
  else if (event === 'notification:read' && payload.notificationId && payload.readAt) target.emit(event, { notificationId: payload.notificationId, readAt: payload.readAt })
  else if (event === 'notification:readAll' && payload.readAt) target.emit(event, { readAt: payload.readAt })
}

export function publishMessageEvent(event: 'message:new' | 'message:updated', payload: RealtimeMessagePayload): void {
  const room = payload.project ? projectRoom(payload.project) : workspaceRoom(payload.workspace)
  io?.to(room).emit(event, { message: payload })
}

export function publishMessageDeleted(payload: MessageDeletedPayload): void {
  const room = payload.projectId ? projectRoom(payload.projectId) : workspaceRoom(payload.workspaceId)
  io?.to(room).emit('message:deleted', payload)
}

export function publishMessageRead(payload: MessageReadPayload): void {
  const room = payload.projectId ? projectRoom(payload.projectId) : workspaceRoom(payload.workspaceId)
  io?.to(room).emit('message:read', payload)
}

export function getActiveConversationUserIds(workspaceId: string, projectId: string | null): string[] {
  if (!io) return []
  const key = conversationKey(workspaceId, projectId)
  const activeUserIds = new Set<string>()
  for (const rawSocket of io.sockets.sockets.values()) {
    const socket = rawSocket as RealtimeSocket
    if (socket.data.activeConversations.has(key)) activeUserIds.add(socket.data.userId)
  }
  return [...activeUserIds]
}

export function publishUnreadCount(userId: string, payload: ConversationUnreadCountPayload): void {
  io?.to(userRoom(userId)).emit('conversation:unreadCountUpdated', payload)
}

export function publishUnreadMessageIncrement(userIds: string[], senderId: string, workspaceId: string, projectId: string | null, messageId: string): void {
  for (const userId of new Set(userIds)) {
    if (userId === senderId) continue
    publishUnreadCount(userId, { workspaceId, projectId, incrementBy: 1, messageId })
  }
}

export function publishUnreadCountRefresh(userIds: string[], workspaceId: string, projectId: string | null): void {
  for (const userId of new Set(userIds)) publishUnreadCount(userId, { workspaceId, projectId, refresh: true })
}

export function publishWorkspaceCreatedToUser(userId: string, workspace: unknown): void {
  io?.to(userRoom(userId)).emit('workspace:created', { workspace })
  if (typeof workspace === 'object' && workspace !== null && 'id' in workspace && typeof workspace.id === 'string') {
    io?.to(workspaceRoom(workspace.id)).emit('workspace:created', { workspace })
  }
}

export function publishWorkspaceEventToUser(userId: string, event: 'workspace:memberAdded', payload: { workspaceId: string; userId: string; role: string }): void {
  io?.to(userRoom(userId)).emit(event, payload)
}
