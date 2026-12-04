import type { MessageSummary, NotificationSummary, ProjectSummary, TaskSummary, WorkspaceSummary } from '../lib/api'

export interface TaskEventPayload {
  task: TaskSummary
  taskId: string
  projectId: string
  workspaceId: string
}

export interface ClientToServerEvents {
  'workspace:join': (payload: { workspaceId: string }, ack?: (result: { success: boolean; message?: string }) => void) => void
  'workspace:leave': (payload: { workspaceId: string }) => void
  'project:join': (payload: { projectId: string }, ack?: (result: { success: boolean; message?: string }) => void) => void
  'project:leave': (payload: { projectId: string }) => void
  'typing:start': (payload: { workspaceId: string; projectId?: string }) => void
  'typing:stop': (payload: { workspaceId: string; projectId?: string }) => void
  'conversation:watch': (payload: { workspaceId: string; projectId?: string }) => void
  'conversation:unwatch': (payload: { workspaceId: string; projectId?: string }) => void
}

export interface ServerToClientEvents {
  'socket:error': (payload: { message: string }) => void
  'workspace:accessRevoked': (payload: { workspaceId: string }) => void
  'presence:initial': (payload: { workspaceId: string; userIds: string[] }) => void
  'presence:online': (payload: { workspaceId: string; userId: string; name: string }) => void
  'presence:offline': (payload: { workspaceId: string; userId: string }) => void
  'typing:start': (payload: { workspaceId: string; projectId: string | null; userId: string; name: string }) => void
  'typing:stop': (payload: { workspaceId: string; projectId: string | null; userId: string }) => void
  'task:created': (payload: TaskEventPayload) => void
  'task:updated': (payload: TaskEventPayload) => void
  'task:deleted': (payload: { taskId: string; projectId: string; workspaceId: string }) => void
  'task:statusChanged': (payload: TaskEventPayload) => void
  'task:assigned': (payload: TaskEventPayload) => void
  'workspace:created': (payload: { workspace: WorkspaceSummary }) => void
  'workspace:updated': (payload: { workspaceId: string; workspace?: WorkspaceSummary }) => void
  'workspace:memberAdded': (payload: { workspaceId: string; userId: string; role: string }) => void
  'workspace:memberRemoved': (payload: { workspaceId: string; userId: string }) => void
  'workspace:roleChanged': (payload: { workspaceId: string; userId: string; role: string }) => void
  'workspace:ownershipTransferred': (payload: { workspaceId: string; previousOwnerId: string; newOwnerId: string }) => void
  'project:created': (payload: { workspaceId: string; project: ProjectSummary }) => void
  'project:updated': (payload: { workspaceId: string; project: ProjectSummary }) => void
  'project:deleted': (payload: { workspaceId: string; projectId: string }) => void
  'notification:new': (payload: { notification: NotificationSummary }) => void
  'notification:read': (payload: { notificationId: string; readAt: string }) => void
  'notification:readAll': (payload: { readAt: string }) => void
  'message:new': (payload: { message: MessageSummary }) => void
  'message:updated': (payload: { message: MessageSummary }) => void
  'message:deleted': (payload: { messageId: string; workspaceId: string; projectId: string | null; deletedAt: string }) => void
  'message:read': (payload: {
    workspaceId: string
    projectId: string | null
    reader: { id: string; name: string; avatar: string | null }
    lastReadMessage: string
    lastReadMessageAt: string
    lastReadAt: string
  }) => void
  'conversation:unreadCountUpdated': (payload: {
    workspaceId: string
    projectId: string | null
    unreadCount?: number
    incrementBy?: number
    messageId?: string
    refresh?: boolean
  }) => void
}
