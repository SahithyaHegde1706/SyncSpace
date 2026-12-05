import Project from '../models/Project.js'
import { getWorkspaceAccess } from './workspaceAccess.js'

const objectIdPattern = /^[a-f\d]{24}$/i

export type ProjectReportAccessResult =
  | { ok: true; workspace: NonNullable<Awaited<ReturnType<typeof getWorkspaceAccess>>['workspace']>; project: NonNullable<Awaited<ReturnType<typeof Project.findOne>>>; userId: string }
  | { ok: false; status: 400 | 401 | 403 | 404; message: string }

export async function authorizeProjectReportAccess(
  workspaceId: unknown,
  projectId: unknown,
  userId: string | undefined,
  dependencies: {
    access?: typeof getWorkspaceAccess
    findProject?: typeof Project.findOne
  } = {},
): Promise<ProjectReportAccessResult> {
  if (typeof workspaceId !== 'string' || !objectIdPattern.test(workspaceId) || typeof projectId !== 'string' || !objectIdPattern.test(projectId)) {
    return { ok: false, status: 400, message: 'Workspace and project IDs must be valid.' }
  }
  if (!userId) return { ok: false, status: 401, message: 'Authentication is required.' }
  const getAccess = dependencies.access ?? getWorkspaceAccess
  const findProject = dependencies.findProject ?? Project.findOne
  const { workspace, role } = await getAccess(workspaceId, userId)
  if (!workspace) return { ok: false, status: 404, message: 'Workspace was not found.' }
  if (!role) return { ok: false, status: 403, message: 'You do not have access to this workspace.' }
  const project = await findProject({ _id: projectId, workspace: workspaceId })
  if (!project) return { ok: false, status: 404, message: 'Project was not found in this workspace.' }
  return { ok: true, workspace, project, userId }
}
