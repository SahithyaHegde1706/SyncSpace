import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { io } from 'socket.io-client'
import type { CurrentUser } from '../lib/api'
import { RealtimeContext, type RealtimeSocket } from './realtime-context'

interface RealtimeProviderProps {
  token: string | null
  user: CurrentUser | null
  logout: () => void
  children: ReactNode
}

export function RealtimeProvider({ token, user, logout, children }: RealtimeProviderProps) {
  const [sessionSocket, setSessionSocket] = useState<{ socket: RealtimeSocket; token: string; userId: string } | null>(null)
  const [isConnected, setIsConnected] = useState(false)
  const [connectionError, setConnectionError] = useState('')
  const userId = user?.id

  useEffect(() => {
    if (!token || !userId) return
    const apiUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:5000/api'
    const socketOrigin = new URL(apiUrl).origin
    const connection: RealtimeSocket = io(socketOrigin, { auth: { token }, autoConnect: true, reconnection: true, reconnectionAttempts: Infinity })
    const publishSocket = () => setSessionSocket({ socket: connection, token, userId })
    connection.on('connect', () => { publishSocket(); setIsConnected(true); setConnectionError('') })
    connection.on('disconnect', () => setIsConnected(false))
    connection.on('connect_error', (error) => {
      publishSocket()
      setIsConnected(false)
      setConnectionError('Real-time updates are reconnecting. Your regular workspace actions remain available.')
      if (/invalid authentication token|invalid authentication session|authentication required|token expired/i.test(error.message)) logout()
    })
    connection.on('socket:error', (error) => {
      setConnectionError(error.message || 'Real-time authorization failed.')
      if (/invalid authentication token|invalid authentication session|token expired/i.test(error.message)) logout()
    })
    return () => {
      connection.removeAllListeners()
      connection.disconnect()
    }
  }, [token, userId, logout])

  const activeSocket = token && userId && sessionSocket?.token === token && sessionSocket.userId === userId ? sessionSocket.socket : null
  const value = useMemo(() => ({ socket: activeSocket, isConnected: Boolean(activeSocket?.connected && isConnected), connectionError: activeSocket ? connectionError : '' }), [activeSocket, isConnected, connectionError])
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>
}
