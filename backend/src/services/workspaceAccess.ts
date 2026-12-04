import Workspace, {
  type WorkspaceDocument,
  type WorkspaceMemberRole,
} from '../models/Workspace.js'

export interface WorkspaceAccess {
  workspace: WorkspaceDocument | null
  role: WorkspaceMemberRole | null
}

export async function getWorkspaceAccess(
  workspaceId: string,
  userId: string,
): Promise<WorkspaceAccess> {
  const workspace = await Workspace.findById(workspaceId)
  if (!workspace) return { workspace: null, role: null }

  const membership = workspace.members.find((member) => member.user.toString() === userId)
  return { workspace, role: membership?.role ?? null }
}

export function canManageWorkspace(role: WorkspaceMemberRole | null): boolean {
  return role === 'owner' || role === 'admin'
}
