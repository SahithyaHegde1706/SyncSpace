const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:5000/api').replace(/\/+$/, '')

export class ApiError extends Error {
  readonly status: number | undefined

  constructor(
    message: string,
    status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'ApiError'
    this.status = status
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, 'body' | 'method'> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
}

export async function apiRequest<T>(
  path: string,
  { method = 'GET', body, headers, ...options }: ApiRequestOptions = {},
): Promise<T> {
  const url = `${API_BASE_URL}/${path.split('/').filter(Boolean).join('/')}`
  const requestHeaders = new Headers(headers)

  if (body !== undefined && !requestHeaders.has('Content-Type')) {
    requestHeaders.set('Content-Type', 'application/json')
  }

  let response: Response
  try {
    response = await fetch(url, {
      ...options,
      method,
      headers: requestHeaders,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError('Unable to reach the SyncSpace API. Check your connection and try again.', undefined, { cause: error })
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch (error) {
    if (!response.ok) {
      throw new ApiError(`API request failed with status ${response.status}.`, response.status, { cause: error })
    }
    throw new ApiError('The API returned an invalid JSON response.', response.status, { cause: error })
  }

  if (!response.ok) {
    const message =
      typeof payload === 'object' && payload !== null && 'message' in payload && typeof payload.message === 'string'
        ? payload.message
        : `API request failed with status ${response.status}.`
    throw new ApiError(message, response.status)
  }

  return payload as T
}

export interface HealthResponse {
  status: 'ok'
  message: string
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/health', { signal })
}

export interface AuthUser {
  id: string
  name: string
  email: string
}

export interface CurrentUser extends AuthUser {
  avatar: string | null
  bio: string | null
}

export interface CurrentUserResponse {
  success: true
  user: CurrentUser
}

export interface ProfileUpdateRequest {
  name?: string
  bio?: string
  avatar?: string
}

export interface ProfileUpdateResponse {
  success: true
  message: string
  user: CurrentUser
}

export interface SignupRequest {
  name: string
  email: string
  password: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface SignupResponse {
  success: true
  message: string
  user: AuthUser
}

export interface LoginResponse {
  success: true
  message: string
  token: string
  user: AuthUser
}

export function signup(input: SignupRequest): Promise<SignupResponse> {
  return apiRequest<SignupResponse>('/auth/signup', {
    method: 'POST',
    body: input,
  })
}

export function login(input: LoginRequest): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/auth/login', {
    method: 'POST',
    body: input,
  })
}

export function getCurrentUser(token: string, signal?: AbortSignal): Promise<CurrentUserResponse> {
  return apiRequest<CurrentUserResponse>('/auth/me', {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  })
}

export function updateProfile(
  token: string,
  input: ProfileUpdateRequest,
): Promise<ProfileUpdateResponse> {
  return apiRequest<ProfileUpdateResponse>('/auth/profile', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}` },
    body: input,
  })
}
