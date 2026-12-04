import { useCallback, useEffect, useRef, useState } from 'react'
import { useRealtime } from '../contexts/useRealtime'

export interface TypingUser { userId: string; name: string }

export function useTyping(workspaceId: string, projectId?: string, currentUserId?: string) {
  const { socket } = useRealtime()
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([])
  const stopTimer = useRef<number | undefined>(undefined)
  const contextMatches = useCallback((payload: { workspaceId?: string; projectId?: string | null }) => payload.workspaceId === workspaceId && (payload.projectId ?? null) === (projectId ?? null), [workspaceId, projectId])

  useEffect(() => {
    if (!socket) return
    const onStart = (payload: { workspaceId: string; projectId: string | null; userId: string; name: string }) => {
      if (!contextMatches(payload) || payload.userId === currentUserId) return
      setTypingUsers((current) => current.some((user) => user.userId === payload.userId) ? current : [...current, { userId: payload.userId, name: payload.name }])
    }
    const onStop = (payload: { workspaceId: string; projectId: string | null; userId: string }) => {
      if (!contextMatches(payload)) return
      setTypingUsers((current) => current.filter((user) => user.userId !== payload.userId))
    }
    socket.on('typing:start', onStart)
    socket.on('typing:stop', onStop)
    return () => { socket.off('typing:start', onStart); socket.off('typing:stop', onStop) }
  }, [socket, contextMatches, currentUserId])

  const stopTyping = useCallback(() => {
    if (stopTimer.current) window.clearTimeout(stopTimer.current)
    socket?.emit('typing:stop', { workspaceId, ...(projectId ? { projectId } : {}) })
  }, [socket, workspaceId, projectId])

  const startTyping = useCallback(() => {
    socket?.emit('typing:start', { workspaceId, ...(projectId ? { projectId } : {}) })
    if (stopTimer.current) window.clearTimeout(stopTimer.current)
    stopTimer.current = window.setTimeout(stopTyping, 1800)
  }, [socket, workspaceId, projectId, stopTyping])

  useEffect(() => () => {
    if (stopTimer.current) window.clearTimeout(stopTimer.current)
    socket?.emit('typing:stop', { workspaceId, ...(projectId ? { projectId } : {}) })
  }, [socket, workspaceId, projectId])
  return { typingUsers, startTyping, stopTyping }
}
