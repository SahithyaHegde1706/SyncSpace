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
  listWorkspaceMembers,
  removeWorkspaceMember,
  transferWorkspaceOwnership,
  updateWorkspaceMemberRole,
} from '../controllers/workspaceMemberController.js'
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
workspaceRoutes.get('/:workspaceId/members', authMiddleware, listWorkspaceMembers)
workspaceRoutes.patch('/:workspaceId/members/:memberId/role', authMiddleware, updateWorkspaceMemberRole)
workspaceRoutes.delete('/:workspaceId/members/me', authMiddleware, leaveWorkspace)
workspaceRoutes.delete('/:workspaceId/members/:memberId', authMiddleware, removeWorkspaceMember)
workspaceRoutes.patch('/:workspaceId/transfer-ownership', authMiddleware, transferWorkspaceOwnership)
workspaceRoutes.post('/:workspaceId/projects', authMiddleware, createProject)
workspaceRoutes.get('/:workspaceId/projects', authMiddleware, listWorkspaceProjects)
workspaceRoutes.get('/', authMiddleware, listWorkspaces)
workspaceRoutes.get('/:workspaceId', authMiddleware, getWorkspace)

export default workspaceRoutes
