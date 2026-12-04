const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:5000/api').replace(/\/+$/, '')
export const AUTH_SESSION_TOKEN_KEY = 'syncspace.session-token'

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

async function authenticatedApiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  let token: string | null
  try {
    token = window.sessionStorage.getItem(AUTH_SESSION_TOKEN_KEY)
  } catch {
    token = null
  }
  if (!token) throw new ApiError('Please sign in to continue.', 401)

  const headers = new Headers(options.headers)
  headers.set('Authorization', `Bearer ${token}`)
  return apiRequest<T>(path, { ...options, headers })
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

export type WorkspaceRole = 'owner' | 'admin' | 'member'
export type WorkspaceVisibility = 'private' | 'public'

export interface WorkspaceUserSummary {
  id: string
  name: string
  email: string
  avatar: string | null
  bio: string | null
}

export interface WorkspaceMemberSummary {
  user: WorkspaceUserSummary | null
  role: WorkspaceRole
  joinedAt: string
}

export interface WorkspaceSummary {
  id: string
  name: string
  description: string | null
  owner: WorkspaceUserSummary | null
  members: WorkspaceMemberSummary[]
  visibility: WorkspaceVisibility
  createdAt: string
  updatedAt: string
}

export interface WorkspaceCreateResponse {
  success: true
  message: string
  workspace: {
    id: string
    name: string
    description: string | null
    owner: string
    members: Array<{ user: string; role: WorkspaceRole; joinedAt: string }>
    visibility: WorkspaceVisibility
    createdAt: string
    updatedAt: string
  }
}

export interface WorkspaceListResponse {
  success: true
  workspaces: WorkspaceSummary[]
}

export interface WorkspaceDetailResponse {
  success: true
  workspace: WorkspaceSummary
}

export interface WorkspaceMembersResponse {
  success: true
  members: WorkspaceMemberSummary[]
}

export interface WorkspaceCreateInput {
  name: string
  description?: string
  visibility?: WorkspaceVisibility
}

export type ProjectStatus = 'planning' | 'active' | 'on-hold' | 'completed'
export type ProjectPriority = 'low' | 'medium' | 'high'

export interface ProjectSummary {
  id: string
  name: string
  description: string | null
  workspace: string
  createdBy: string
  status: ProjectStatus
  priority: ProjectPriority
  startDate: string | null
  dueDate: string | null
  createdAt: string
  updatedAt: string
}

export interface ProjectListResponse {
  success: true
  projects: ProjectSummary[]
}

export interface ProjectDetailResponse {
  success: true
  project: ProjectSummary
}

export interface ProjectCreateInput {
  name: string
  description?: string
  status?: ProjectStatus
  priority?: ProjectPriority
  startDate?: string
  dueDate?: string
}

export interface ProjectCreateResponse {
  success: true
  message: string
  project: ProjectSummary
}

export type TaskStatus = 'todo' | 'in-progress' | 'in-review' | 'completed'
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'

export interface TaskSummary {
  id: string
  title: string
  description: string | null
  project: string
  createdBy: string
  assignees: string[]
  status: TaskStatus
  priority: TaskPriority
  startDate: string | null
  dueDate: string | null
  completedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface TaskInput {
  title?: string
  description?: string
  assignees?: string[]
  status?: TaskStatus
  priority?: TaskPriority
  startDate?: string
  dueDate?: string
}

export interface TaskListResponse {
  success: true
  tasks: TaskSummary[]
}

export interface TaskResponse {
  success: true
  message?: string
  task: TaskSummary
}

export interface TaskDeleteResponse {
  success: true
  message: string
}

export interface NotificationSummary {
  id: string
  actor: { id: string; name: string; avatar: string | null } | null
  workspace: string
  project: string | null
  task: string | null
  type: string
  message: string
  readAt: string | null
  createdAt: string
}

export interface NotificationsResponse {
  success: true
  notifications: NotificationSummary[]
}

export interface MessageAttachmentSummary {
  url: string | null
  fileName: string
  mimeType: string
  sizeBytes: number
}

export interface UploadedAttachmentSummary extends MessageAttachmentSummary {
  id: string
}

export interface AttachmentUploadResponse {
  success: true
  attachment: UploadedAttachmentSummary
}

export interface MessageSummary {
  id: string
  workspace: string
  project: string | null
  sender: { id: string; name: string; avatar: string | null } | null
  content: string | null
  replyTo: string | null
  attachments: MessageAttachmentSummary[]
  editedAt: string | null
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface MessageListResponse {
  success: true
  messages: MessageSummary[]
  pagination: { limit: number; hasMore: boolean; nextCursor: string | null }
}

export interface MessageResponse {
  success: true
  message: MessageSummary
}

export interface MessageDeleteEvent {
  messageId: string
  workspaceId: string
  projectId: string | null
  deletedAt: string
}

export interface ConversationReader {
  id: string
  name: string
  avatar: string | null
  lastReadMessage: string
  lastReadMessageAt: string
  lastReadAt: string
}

export interface ConversationReadersResponse {
  success: true
  readers: ConversationReader[]
}

export interface ConversationReadResponse {
  success: true
  readState: {
    reader: { id: string; name: string; avatar: string | null }
    lastReadMessage: string
    lastReadMessageAt: string
    lastReadAt: string
  }
  unreadCount: number
}

export interface ConversationUnreadCount {
  workspaceId: string
  projectId: string | null
  unreadCount: number
}

export interface ConversationUnreadCountsResponse {
  success: true
  counts: ConversationUnreadCount[]
}

export interface MessagePageOptions {
  limit?: number
  before?: string
}

function messageQuery(options: MessagePageOptions): string {
  const query = new URLSearchParams()
  if (options.limit !== undefined) query.set('limit', String(options.limit))
  if (options.before) query.set('before', options.before)
  return query.size ? `?${query.toString()}` : ''
}

export function getWorkspaceMessages(workspaceId: string, options: MessagePageOptions = {}, signal?: AbortSignal): Promise<MessageListResponse> {
  return authenticatedApiRequest<MessageListResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/messages${messageQuery(options)}`, { signal })
}

export function getProjectMessages(projectId: string, options: MessagePageOptions = {}, signal?: AbortSignal): Promise<MessageListResponse> {
  return authenticatedApiRequest<MessageListResponse>(`/projects/${encodeURIComponent(projectId)}/messages${messageQuery(options)}`, { signal })
}

export function sendWorkspaceMessage(workspaceId: string, input: { content?: string; attachmentIds?: string[]; replyTo?: string }): Promise<MessageResponse> {
  return authenticatedApiRequest<MessageResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/messages`, { method: 'POST', body: input })
}

export function sendProjectMessage(projectId: string, input: { content?: string; attachmentIds?: string[]; replyTo?: string }): Promise<MessageResponse> {
  return authenticatedApiRequest<MessageResponse>(`/projects/${encodeURIComponent(projectId)}/messages`, { method: 'POST', body: input })
}

export function uploadConversationAttachment(
  workspaceId: string,
  projectId: string | undefined,
  file: File,
  onProgress: (percentage: number) => void,
): Promise<AttachmentUploadResponse> {
  let token: string | null
  try {
    token = window.sessionStorage.getItem(AUTH_SESSION_TOKEN_KEY)
  } catch {
    token = null
  }
  if (!token) return Promise.reject(new ApiError('Please sign in to continue.', 401))

  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''
  const url = `${API_BASE_URL}/workspaces/${encodeURIComponent(workspaceId)}/attachments${query}`
  const data = new FormData()
  data.append('file', file, file.name)

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', url)
    request.setRequestHeader('Authorization', `Bearer ${token}`)
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    }
    request.onerror = () => reject(new ApiError('Unable to reach the SyncSpace API. Check your connection and try again.'))
    request.onload = () => {
      let payload: unknown
      try {
        payload = JSON.parse(request.responseText)
      } catch {
        reject(new ApiError('The API returned an invalid response.', request.status))
        return
      }
      if (request.status < 200 || request.status >= 300) {
        const message = typeof payload === 'object' && payload !== null && 'message' in payload && typeof payload.message === 'string'
          ? payload.message
          : `API request failed with status ${request.status}.`
        reject(new ApiError(message, request.status))
        return
      }
      onProgress(100)
      resolve(payload as AttachmentUploadResponse)
    }
    request.send(data)
  })
}

export function deletePendingConversationAttachment(workspaceId: string, attachmentId: string, projectId?: string): Promise<{ success: true; message: string }> {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : ''
  return authenticatedApiRequest(`/workspaces/${encodeURIComponent(workspaceId)}/attachments/${encodeURIComponent(attachmentId)}${query}`, { method: 'DELETE' })
}

export function updateMessage(messageId: string, content: string): Promise<MessageResponse> {
  return authenticatedApiRequest<MessageResponse>(`/messages/${encodeURIComponent(messageId)}`, { method: 'PATCH', body: { content } })
}

export function deleteMessage(messageId: string): Promise<MessageResponse> {
  return authenticatedApiRequest<MessageResponse>(`/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' })
}

export function markWorkspaceConversationRead(workspaceId: string, messageId: string): Promise<ConversationReadResponse> {
  return authenticatedApiRequest<ConversationReadResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/messages/read`, { method: 'POST', body: { messageId } })
}

export function markProjectConversationRead(projectId: string, messageId: string): Promise<ConversationReadResponse> {
  return authenticatedApiRequest<ConversationReadResponse>(`/projects/${encodeURIComponent(projectId)}/messages/read`, { method: 'POST', body: { messageId } })
}

export function getWorkspaceConversationReaders(workspaceId: string, signal?: AbortSignal): Promise<ConversationReadersResponse> {
  return authenticatedApiRequest<ConversationReadersResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/messages/readers`, { signal })
}

export function getProjectConversationReaders(projectId: string, signal?: AbortSignal): Promise<ConversationReadersResponse> {
  return authenticatedApiRequest<ConversationReadersResponse>(`/projects/${encodeURIComponent(projectId)}/messages/readers`, { signal })
}

export function getMessageReaders(messageId: string, signal?: AbortSignal): Promise<ConversationReadersResponse> {
  return authenticatedApiRequest<ConversationReadersResponse>(`/messages/${encodeURIComponent(messageId)}/readers`, { signal })
}

export function getConversationUnreadCounts(signal?: AbortSignal): Promise<ConversationUnreadCountsResponse> {
  return authenticatedApiRequest<ConversationUnreadCountsResponse>('/conversations/unread-counts', { signal })
}

export function getWorkspaces(signal?: AbortSignal): Promise<WorkspaceListResponse> {
  return authenticatedApiRequest<WorkspaceListResponse>('/workspaces', { signal })
}

export function createWorkspace(input: WorkspaceCreateInput): Promise<WorkspaceCreateResponse> {
  return authenticatedApiRequest<WorkspaceCreateResponse>('/workspaces', { method: 'POST', body: input })
}

export function getWorkspace(workspaceId: string, signal?: AbortSignal): Promise<WorkspaceDetailResponse> {
  return authenticatedApiRequest<WorkspaceDetailResponse>(`/workspaces/${encodeURIComponent(workspaceId)}`, { signal })
}

export function getWorkspaceMembers(workspaceId: string, signal?: AbortSignal): Promise<WorkspaceMembersResponse> {
  return authenticatedApiRequest<WorkspaceMembersResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/members`, { signal })
}

export function getWorkspaceProjects(workspaceId: string, signal?: AbortSignal): Promise<ProjectListResponse> {
  return authenticatedApiRequest<ProjectListResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/projects`, { signal })
}

export function createProject(workspaceId: string, input: ProjectCreateInput): Promise<ProjectCreateResponse> {
  return authenticatedApiRequest<ProjectCreateResponse>(`/workspaces/${encodeURIComponent(workspaceId)}/projects`, {
    method: 'POST',
    body: input,
  })
}

export function getProject(projectId: string, signal?: AbortSignal): Promise<ProjectDetailResponse> {
  return authenticatedApiRequest<ProjectDetailResponse>(`/projects/${encodeURIComponent(projectId)}`, { signal })
}

export function getProjectTasks(projectId: string, filters: { priority?: TaskPriority; assignee?: string } = {}, signal?: AbortSignal): Promise<TaskListResponse> {
  const query = new URLSearchParams()
  if (filters.priority) query.set('priority', filters.priority)
  if (filters.assignee) query.set('assignee', filters.assignee)
  const suffix = query.size ? `?${query.toString()}` : ''
  return authenticatedApiRequest<TaskListResponse>(`/projects/${encodeURIComponent(projectId)}/tasks${suffix}`, { signal })
}

export function createTask(projectId: string, input: TaskInput): Promise<TaskResponse> {
  return authenticatedApiRequest<TaskResponse>(`/projects/${encodeURIComponent(projectId)}/tasks`, { method: 'POST', body: input })
}

export function getTask(taskId: string, signal?: AbortSignal): Promise<TaskResponse> {
  return authenticatedApiRequest<TaskResponse>(`/tasks/${encodeURIComponent(taskId)}`, { signal })
}

export function updateTask(taskId: string, input: TaskInput): Promise<TaskResponse> {
  return authenticatedApiRequest<TaskResponse>(`/tasks/${encodeURIComponent(taskId)}`, { method: 'PATCH', body: input })
}

export function deleteTask(taskId: string): Promise<TaskDeleteResponse> {
  return authenticatedApiRequest<TaskDeleteResponse>(`/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' })
}

export function getNotifications(signal?: AbortSignal): Promise<NotificationsResponse> {
  return authenticatedApiRequest<NotificationsResponse>('/notifications', { signal })
}

export function getUnreadNotificationCount(signal?: AbortSignal): Promise<{ success: true; count: number }> {
  return authenticatedApiRequest<{ success: true; count: number }>('/notifications/unread-count', { signal })
}

export function markNotificationRead(notificationId: string): Promise<{ success: boolean; notification?: NotificationSummary }> {
  return authenticatedApiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH' })
}

export function markAllNotificationsRead(): Promise<{ success: true; modifiedCount: number }> {
  return authenticatedApiRequest('/notifications/read-all', { method: 'PATCH' })
}
