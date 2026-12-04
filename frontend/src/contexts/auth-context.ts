import { createContext } from 'react'
import type { CurrentUser, LoginRequest, SignupRequest } from '../lib/api'

export interface AuthContextValue {
  user: CurrentUser | null
  isLoading: boolean
  isAuthenticated: boolean
  login: (input: LoginRequest) => Promise<void>
  signup: (input: SignupRequest) => Promise<void>
  logout: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
