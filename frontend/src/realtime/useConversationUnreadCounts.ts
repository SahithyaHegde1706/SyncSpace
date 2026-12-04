import { useCallback, useEffect, useRef, useState } from 'react'
import { useRealtime } from '../contexts/useRealtime'
import { getConversationUnreadCounts, type ConversationUnreadCount } from '../lib/api'

function keyOf(workspaceId: string, projectId: string | null) {
  return `${workspaceId}:${projectId ?? ''}`
}

export function useConversationUnreadCounts() {
  const { socket } = useRealtime()
  const [counts, setCounts] = useState<ConversationUnreadCount[]>([])
  const requestRef = useRef<AbortController | null>(null)
  const refreshTimerRef = useRef<number | null>(null)
  const appliedMessagesRef = useRef(new Set<string>())

  const refresh = useCallback(async () => {
    requestRef.current?.abort()
    const controller = new AbortController()
    requestRef.current = controller
    try {
      const response = await getConversationUnreadCounts(controller.signal)
      if (!controller.signal.aborted) setCounts(response.counts)
    } catch {
      // The page remains usable if unread counts cannot be refreshed.
    }
  }, [])

  const countFor = useCallback((workspaceId: string, projectId: string | null = null) => {
    return counts.find((item) => item.workspaceId === workspaceId && item.projectId === projectId)?.unreadCount ?? 0
  }, [counts])

  const setCountFor = useCallback((workspaceId: string, projectId: string | null, unreadCount: number) => {
    setCounts((current) => {
      const key = keyOf(workspaceId, projectId)
      const next = current.filter((item) => keyOf(item.workspaceId, item.projectId) !== key)
      return [...next, { workspaceId, projectId, unreadCount: Math.max(0, unreadCount) }]
    })
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh() }, 0)
    return () => {
      window.clearTimeout(timer)
      requestRef.current?.abort()
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
    }
  }, [refresh])

  useEffect(() => {
    if (!socket) return
    const scheduleRefresh = () => {
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
      refreshTimerRef.current = window.setTimeout(() => { void refresh() }, 120)
    }
    const onUpdated = (payload: {
      workspaceId: string
      projectId: string | null
      unreadCount?: number
      incrementBy?: number
      messageId?: string
      refresh?: boolean
    }) => {
      if (!payload || typeof payload.workspaceId !== 'string'
        || (typeof payload.projectId !== 'string' && payload.projectId !== null)) return
      if (payload.refresh) {
        scheduleRefresh()
        return
      }
      const key = keyOf(payload.workspaceId, payload.projectId)
      if (typeof payload.unreadCount === 'number' && Number.isFinite(payload.unreadCount)) {
        setCountFor(payload.workspaceId, payload.projectId, payload.unreadCount)
      } else if (payload.incrementBy === 1 && typeof payload.messageId === 'string') {
        const eventKey = `${key}:${payload.messageId}`
        if (appliedMessagesRef.current.has(eventKey)) return
        appliedMessagesRef.current.add(eventKey)
        if (appliedMessagesRef.current.size > 1000) appliedMessagesRef.current.clear()
        setCounts((current) => {
          const existing = current.find((item) => keyOf(item.workspaceId, item.projectId) === key)
          if (existing) return current.map((item) => keyOf(item.workspaceId, item.projectId) === key ? { ...item, unreadCount: item.unreadCount + 1 } : item)
          return [...current, { workspaceId: payload.workspaceId, projectId: payload.projectId, unreadCount: 1 }]
        })
        scheduleRefresh()
      }
    }
    const onConnect = () => { void refresh() }
    socket.on('conversation:unreadCountUpdated', onUpdated)
    socket.on('connect', onConnect)
    return () => {
      socket.off('conversation:unreadCountUpdated', onUpdated)
      socket.off('connect', onConnect)
    }
  }, [socket, refresh, setCountFor])

  return { counts, countFor, setCountFor, refresh }
}
