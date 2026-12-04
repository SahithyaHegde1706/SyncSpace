import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { AuthContext, type AuthContextValue } from './auth-context'
import { RealtimeProvider } from './RealtimeProvider'
import {
  ApiError,
  AUTH_SESSION_TOKEN_KEY,
  getCurrentUser,
  login as loginRequest,
  signup as signupRequest,
  updateProfile as updateProfileRequest,
  type CurrentUser,
  type LoginRequest,
  type ProfileUpdateRequest,
  type ProfileUpdateResponse,
  type SignupRequest,
} from '../lib/api'

const SESSION_TOKEN_KEY = AUTH_SESSION_TOKEN_KEY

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

  const refreshUser = useCallback(async () => {
    if (!token) throw new ApiError('Please sign in to view your profile.', 401)
    try {
      const response = await getCurrentUser(token)
      setUser(response.user)
      return response.user
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) logout()
      throw error
    }
  }, [token, logout])

  const updateProfile = useCallback(async (input: ProfileUpdateRequest): Promise<ProfileUpdateResponse> => {
    if (!token) throw new ApiError('Please sign in to update your profile.', 401)
    const response = await updateProfileRequest(token, input)
    setUser(response.user)
    return response
  }, [token])

  const value = useMemo<AuthContextValue>(() => ({
    user,
    isLoading,
    isAuthenticated: Boolean(user && token),
    login,
    signup,
    refreshUser,
    updateProfile,
    logout,
  }), [user, token, isLoading, login, signup, refreshUser, updateProfile, logout])

  return (
    <AuthContext.Provider value={value}>
      <RealtimeProvider token={token} user={user} logout={logout}>{children}</RealtimeProvider>
    </AuthContext.Provider>
  )
}

