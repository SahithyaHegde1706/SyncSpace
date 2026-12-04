import { useCallback, useEffect } from 'react'
import { useRealtime } from '../contexts/useRealtime'

export function useWorkspaceRoom(workspaceId: string | undefined) {
  const { socket, isConnected } = useRealtime()
  const join = useCallback(() => {
    if (workspaceId && socket?.connected) socket.emit('workspace:join', { workspaceId })
  }, [workspaceId, socket])
  useEffect(() => {
    if (!workspaceId || !socket) return
    const enter = () => socket.emit('workspace:join', { workspaceId })
    const leave = () => socket.emit('workspace:leave', { workspaceId })
    if (socket.connected) enter()
    socket.on('connect', enter)
    return () => { socket.off('connect', enter); leave() }
  }, [workspaceId, socket])
  return { socket, isConnected, join }
}

export function useProjectRoom(projectId: string | undefined) {
  const { socket, isConnected } = useRealtime()
  useEffect(() => {
    if (!projectId || !socket) return
    const enter = () => socket.emit('project:join', { projectId })
    const leave = () => socket.emit('project:leave', { projectId })
    if (socket.connected) enter()
    socket.on('connect', enter)
    return () => { socket.off('connect', enter); leave() }
  }, [projectId, socket])
  return { socket, isConnected }
}
