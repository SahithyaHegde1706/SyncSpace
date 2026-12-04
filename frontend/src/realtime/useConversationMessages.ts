import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getProjectConversationReaders,
  getProjectMessages,
  getWorkspaceConversationReaders,
  getWorkspaceMessages,
  markProjectConversationRead,
  markWorkspaceConversationRead,
  type ConversationReadResponse,
  type ConversationReader,
  type MessageSummary,
} from '../lib/api'
import { useProjectRoom, useWorkspaceRoom } from './useRooms'

interface ConversationMessagesOptions {
  workspaceId: string
  projectId?: string
  joinWorkspaceRoom?: boolean
}

function orderMessages(messages: MessageSummary[]): MessageSummary[] {
  return [...messages].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  )
}

function isMessage(value: unknown): value is MessageSummary {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Partial<MessageSummary>
  return typeof message.id === 'string'
    && typeof message.workspace === 'string'
    && (typeof message.project === 'string' || message.project === null)
    && typeof message.createdAt === 'string'
    && Array.isArray(message.attachments)
}

export function useConversationMessages({ workspaceId, projectId, joinWorkspaceRoom = true }: ConversationMessagesOptions) {
  const workspaceRoom = useWorkspaceRoom(projectId || !joinWorkspaceRoom ? undefined : workspaceId)
  const projectRoom = useProjectRoom(projectId)
  const socket = projectId ? projectRoom.socket : workspaceRoom.socket
  const [messages, setMessages] = useState<MessageSummary[]>([])
  const [readers, setReaders] = useState<ConversationReader[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isLoadingOlder, setIsLoadingOlder] = useState(false)
  const [pagination, setPagination] = useState({ hasMore: false, nextCursor: null as string | null })
  const [error, setError] = useState('')
  const requestRef = useRef<AbortController | null>(null)
  const olderRequestRef = useRef<AbortController | null>(null)
  const olderLoadingRef = useRef(false)

  const upsertMessage = useCallback((message: MessageSummary) => {
    if (message.workspace !== workspaceId || message.project !== (projectId ?? null)) return
    setMessages((current) => {
      const next = new Map(current.map((item) => [item.id, item]))
      next.set(message.id, message)
      return orderMessages([...next.values()])
    })
  }, [workspaceId, projectId])

  const refresh = useCallback(async () => {
    requestRef.current?.abort()
    const request = new AbortController()
    requestRef.current = request
    try {
      await Promise.resolve()
      if (request.signal.aborted) return
      setIsLoading(true)
      setError('')
      const [response, readerResponse] = await Promise.all([
        projectId
          ? getProjectMessages(projectId, { limit: 30 }, request.signal)
          : getWorkspaceMessages(workspaceId, { limit: 30 }, request.signal),
        (projectId
          ? getProjectConversationReaders(projectId, request.signal)
          : getWorkspaceConversationReaders(workspaceId, request.signal)).catch(() => null),
      ])
      if (request.signal.aborted) return
      const unique = new Map<string, MessageSummary>()
      for (const message of response.messages) {
        if (isMessage(message) && message.workspace === workspaceId && message.project === (projectId ?? null)) {
          unique.set(message.id, message)
        }
      }
      setMessages(orderMessages([...unique.values()]))
      setPagination({ hasMore: response.pagination.hasMore, nextCursor: response.pagination.nextCursor })
      if (readerResponse) setReaders(readerResponse.readers)
    } catch (cause) {
      if (request.signal.aborted) return
      setError(cause instanceof Error ? cause.message : 'Unable to load conversation messages.')
    } finally {
      if (!request.signal.aborted) setIsLoading(false)
    }
  }, [workspaceId, projectId])

  const loadOlder = useCallback(async () => {
    if (!pagination.hasMore || !pagination.nextCursor || olderLoadingRef.current) return
    olderLoadingRef.current = true
    olderRequestRef.current?.abort()
    const request = new AbortController()
    olderRequestRef.current = request
    setIsLoadingOlder(true)
    setError('')
    try {
      const options = { limit: 30, before: pagination.nextCursor }
      const response = projectId
        ? await getProjectMessages(projectId, options, request.signal)
        : await getWorkspaceMessages(workspaceId, options, request.signal)
      if (request.signal.aborted) return
      setMessages((current) => {
        const unique = new Map(current.map((message) => [message.id, message]))
        for (const message of response.messages) {
          if (isMessage(message) && message.workspace === workspaceId && message.project === (projectId ?? null)) {
            unique.set(message.id, message)
          }
        }
        return orderMessages([...unique.values()])
      })
      setPagination({ hasMore: response.pagination.hasMore, nextCursor: response.pagination.nextCursor })
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : 'Unable to load older messages.')
    } finally {
      olderLoadingRef.current = false
      if (!request.signal.aborted) setIsLoadingOlder(false)
    }
  }, [pagination, projectId, workspaceId])

  const markRead = useCallback(async (messageId: string): Promise<ConversationReadResponse> => {
    const response = projectId
      ? await markProjectConversationRead(projectId, messageId)
      : await markWorkspaceConversationRead(workspaceId, messageId)
    const reader = {
      ...response.readState.reader,
      lastReadMessage: response.readState.lastReadMessage,
      lastReadMessageAt: response.readState.lastReadMessageAt,
      lastReadAt: response.readState.lastReadAt,
    }
    setReaders((current) => {
      const next = new Map(current.map((item) => [item.id, item]))
      next.set(reader.id, reader)
      return [...next.values()]
    })
    return response
  }, [projectId, workspaceId])

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh() }, 0)
    return () => {
      window.clearTimeout(timer)
      requestRef.current?.abort()
      olderRequestRef.current?.abort()
    }
  }, [refresh])

  useEffect(() => {
    if (!socket) return
    const context = { workspaceId, ...(projectId ? { projectId } : {}) }
    const watch = () => socket.emit('conversation:watch', context)
    if (socket.connected) watch()
    socket.on('connect', watch)
    return () => {
      socket.off('connect', watch)
      socket.emit('conversation:unwatch', context)
    }
  }, [socket, workspaceId, projectId])

  useEffect(() => {
    if (!socket) return
    const onNew = (payload: { message: MessageSummary }) => {
      if (isMessage(payload?.message)) upsertMessage(payload.message)
    }
    const onUpdated = (payload: { message: MessageSummary }) => {
      if (isMessage(payload?.message)) upsertMessage(payload.message)
    }
    const onDeleted = (payload: { messageId: string; workspaceId: string; projectId: string | null; deletedAt: string }) => {
      if (!payload || payload.workspaceId !== workspaceId || payload.projectId !== (projectId ?? null)
        || typeof payload.messageId !== 'string' || typeof payload.deletedAt !== 'string') return
      setMessages((current) => current.map((message) => message.id === payload.messageId
        ? { ...message, content: null, attachments: [], deletedAt: payload.deletedAt }
        : message))
    }
    const onRead = (payload: { workspaceId: string; projectId: string | null; reader: { id: string; name: string; avatar: string | null }; lastReadMessage: string; lastReadMessageAt: string; lastReadAt: string }) => {
      if (!payload || payload.workspaceId !== workspaceId || payload.projectId !== (projectId ?? null)
        || typeof payload.reader?.id !== 'string' || typeof payload.reader.name !== 'string'
        || typeof payload.lastReadMessage !== 'string' || typeof payload.lastReadMessageAt !== 'string'
        || typeof payload.lastReadAt !== 'string') return
      const reader: ConversationReader = {
        ...payload.reader,
        lastReadMessage: payload.lastReadMessage,
        lastReadMessageAt: payload.lastReadMessageAt,
        lastReadAt: payload.lastReadAt,
      }
      setReaders((current) => {
        const next = new Map(current.map((item) => [item.id, item]))
        next.set(reader.id, reader)
        return [...next.values()]
      })
    }
    const onConnect = () => { void refresh() }
    socket.on('message:new', onNew)
    socket.on('message:updated', onUpdated)
    socket.on('message:deleted', onDeleted)
    socket.on('message:read', onRead)
    socket.on('connect', onConnect)
    return () => {
      socket.off('message:new', onNew)
      socket.off('message:updated', onUpdated)
      socket.off('message:deleted', onDeleted)
      socket.off('message:read', onRead)
      socket.off('connect', onConnect)
    }
  }, [socket, workspaceId, projectId, upsertMessage, refresh])

  return { messages, readers, isLoading, isLoadingOlder, hasMore: pagination.hasMore, error, refresh, loadOlder, upsertMessage, markRead }
}
