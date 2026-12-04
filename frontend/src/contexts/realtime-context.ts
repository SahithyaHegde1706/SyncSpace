import { createContext } from 'react'
import type { Socket } from 'socket.io-client'
import type { ClientToServerEvents, ServerToClientEvents } from '../realtime/events'

export type RealtimeSocket = Socket<ServerToClientEvents, ClientToServerEvents>

export interface RealtimeContextValue {
  socket: RealtimeSocket | null
  isConnected: boolean
  connectionError: string
}

export const RealtimeContext = createContext<RealtimeContextValue | null>(null)
