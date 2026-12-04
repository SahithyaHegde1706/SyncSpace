import Workspace, {
  type WorkspaceDocument,
  type WorkspaceMemberRole,
} from '../models/Workspace.js'
import type { ClientSession } from 'mongoose'

export interface WorkspaceAccess {
  workspace: WorkspaceDocument | null
  role: WorkspaceMemberRole | null
}

export async function getWorkspaceAccess(
  workspaceId: string,
  userId: string,
  session?: ClientSession,
): Promise<WorkspaceAccess> {
  const query = Workspace.findById(workspaceId)
  const workspace = await (session ? query.session(session) : query)
  if (!workspace) return { workspace: null, role: null }

  const membership = workspace.members.find((member) => member.user.toString() === userId)
  return { workspace, role: membership?.role ?? null }
}

export function canManageWorkspace(role: WorkspaceMemberRole | null): boolean {
  return role === 'owner' || role === 'admin'
}

export function canRemoveWorkspaceMember(
  actorRole: WorkspaceMemberRole | null,
  targetRole: WorkspaceMemberRole,
): boolean {
  return actorRole === 'owner'
    ? targetRole === 'admin' || targetRole === 'member'
    : actorRole === 'admin' && targetRole === 'member'
}
