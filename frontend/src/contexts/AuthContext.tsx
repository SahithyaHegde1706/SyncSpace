import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { AuthContext, type AuthContextValue } from './auth-context'
import {
  ApiError,
  getCurrentUser,
  login as loginRequest,
  signup as signupRequest,
  type CurrentUser,
  type LoginRequest,
  type SignupRequest,
} from '../lib/api'

const SESSION_TOKEN_KEY = 'syncspace.session-token'

interface AuthProviderProps {
  children: ReactNode
}

function clearStoredToken() {
  try {
    window.sessionStorage.removeItem(SESSION_TOKEN_KEY)
  } catch {
    // The in-memory session is still cleared when browser storage is unavailable.
  }
}

function storeToken(token: string) {
  window.sessionStorage.setItem(SESSION_TOKEN_KEY, token)
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    let isCurrent = true

    const restoreSession = async () => {
      let storedToken: string | null
      try {
        storedToken = window.sessionStorage.getItem(SESSION_TOKEN_KEY)
      } catch {
        storedToken = null
      }

      if (!storedToken) {
        if (isCurrent) setIsLoading(false)
        return
      }

      if (isCurrent) setToken(storedToken)
      try {
        const response = await getCurrentUser(storedToken, controller.signal)
        if (isCurrent) setUser(response.user)
      } catch (error) {
        if (!isCurrent || (error instanceof DOMException && error.name === 'AbortError')) return
        setUser(null)
        if (error instanceof ApiError && error.status === 401) {
          clearStoredToken()
          setToken(null)
        }
      } finally {
        if (isCurrent) setIsLoading(false)
      }
    }

    void restoreSession()
    return () => {
      isCurrent = false
      controller.abort()
    }
  }, [])

  const establishSession = useCallback(async (credentials: LoginRequest) => {
    const response = await loginRequest(credentials)
    const currentUserResponse = await getCurrentUser(response.token)
    storeToken(response.token)
    setToken(response.token)
    setUser(currentUserResponse.user)
  }, [])

  const login = useCallback(async (credentials: LoginRequest) => {
    await establishSession(credentials)
  }, [establishSession])

  const signup = useCallback(async (input: SignupRequest) => {
    await signupRequest(input)
    // Signup does not issue a token, so log in with the new credentials to create a session.
    await establishSession({ email: input.email, password: input.password })
  }, [establishSession])

  const logout = useCallback(() => {
    clearStoredToken()
    setToken(null)
    setUser(null)
  }, [])

  const value = useMemo<AuthContextValue>(() => ({
    user,
    isLoading,
    isAuthenticated: Boolean(user && token),
    login,
    signup,
    logout,
  }), [user, token, isLoading, login, signup, logout])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

