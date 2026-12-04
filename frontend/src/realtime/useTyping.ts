import { useCallback, useEffect, useRef, useState } from 'react'
import { useRealtime } from '../contexts/useRealtime'

export interface TypingUser { userId: string; name: string }

export function useTyping(workspaceId: string, projectId?: string, currentUserId?: string) {
  const { socket } = useRealtime()
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([])
  const stopTimer = useRef<number | undefined>(undefined)
  const typingUserTimers = useRef(new Map<string, number>())
  const isTyping = useRef(false)
  const lastStartAt = useRef(0)
  const contextMatches = useCallback((payload: { workspaceId?: string; projectId?: string | null }) => payload.workspaceId === workspaceId && (payload.projectId ?? null) === (projectId ?? null), [workspaceId, projectId])

  useEffect(() => {
    if (!socket) return
    const userTimers = typingUserTimers.current
    const onStart = (payload: { workspaceId: string; projectId: string | null; userId: string; name: string }) => {
      if (!contextMatches(payload) || payload.userId === currentUserId) return
      const previousTimer = userTimers.get(payload.userId)
      if (previousTimer) window.clearTimeout(previousTimer)
      userTimers.set(payload.userId, window.setTimeout(() => {
        userTimers.delete(payload.userId)
        setTypingUsers((current) => current.filter((user) => user.userId !== payload.userId))
      }, 6000))
      setTypingUsers((current) => current.some((user) => user.userId === payload.userId)
        ? current.map((user) => user.userId === payload.userId ? { ...user, name: payload.name } : user)
        : [...current, { userId: payload.userId, name: payload.name }])
    }
    const onStop = (payload: { workspaceId: string; projectId: string | null; userId: string }) => {
      if (!contextMatches(payload)) return
      const timer = userTimers.get(payload.userId)
      if (timer) window.clearTimeout(timer)
      userTimers.delete(payload.userId)
      setTypingUsers((current) => current.filter((user) => user.userId !== payload.userId))
    }
    socket.on('typing:start', onStart)
    socket.on('typing:stop', onStop)
    return () => {
      socket.off('typing:start', onStart)
      socket.off('typing:stop', onStop)
      userTimers.forEach((timer) => window.clearTimeout(timer))
      userTimers.clear()
      setTypingUsers([])
    }
  }, [socket, contextMatches, currentUserId])

  const stopTyping = useCallback(() => {
    if (stopTimer.current) window.clearTimeout(stopTimer.current)
    stopTimer.current = undefined
    if (isTyping.current) socket?.emit('typing:stop', { workspaceId, ...(projectId ? { projectId } : {}) })
    isTyping.current = false
  }, [socket, workspaceId, projectId])

  const startTyping = useCallback(() => {
    if (!isTyping.current) {
      isTyping.current = true
      socket?.emit('typing:start', { workspaceId, ...(projectId ? { projectId } : {}) })
      lastStartAt.current = Date.now()
    } else if (Date.now() - lastStartAt.current >= 2500) {
      socket?.emit('typing:start', { workspaceId, ...(projectId ? { projectId } : {}) })
      lastStartAt.current = Date.now()
    }
    if (stopTimer.current) window.clearTimeout(stopTimer.current)
    stopTimer.current = window.setTimeout(stopTyping, 1800)
  }, [socket, workspaceId, projectId, stopTyping])

  useEffect(() => () => stopTyping(), [stopTyping])
  return { typingUsers, startTyping, stopTyping }
}
