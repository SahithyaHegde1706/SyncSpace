import { Router } from 'express'
import {
  createWorkspace,
  acceptWorkspaceInvitation,
  getWorkspace,
  inviteWorkspaceMember,
  leaveWorkspace,
  listWorkspaces,
  revokeWorkspaceInvitation,
} from '../controllers/workspaceController.js'
import {
  createProject,
  listWorkspaceProjects,
} from '../controllers/projectController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const workspaceRoutes = Router()

workspaceRoutes.post('/', authMiddleware, createWorkspace)
workspaceRoutes.post('/invitations/accept', authMiddleware, acceptWorkspaceInvitation)
workspaceRoutes.post('/:workspaceId/invitations', authMiddleware, inviteWorkspaceMember)
workspaceRoutes.delete('/:workspaceId/invitations/:invitationId', authMiddleware, revokeWorkspaceInvitation)
workspaceRoutes.delete('/:workspaceId/members/me', authMiddleware, leaveWorkspace)
workspaceRoutes.post('/:workspaceId/projects', authMiddleware, createProject)
workspaceRoutes.get('/:workspaceId/projects', authMiddleware, listWorkspaceProjects)
workspaceRoutes.get('/', authMiddleware, listWorkspaces)
workspaceRoutes.get('/:workspaceId', authMiddleware, getWorkspace)

export default workspaceRoutes
