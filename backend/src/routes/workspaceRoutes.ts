import { Router } from 'express'
import {
  createWorkspace,
  getWorkspace,
  listWorkspaces,
} from '../controllers/workspaceController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const workspaceRoutes = Router()

workspaceRoutes.post('/', authMiddleware, createWorkspace)
workspaceRoutes.get('/', authMiddleware, listWorkspaces)
workspaceRoutes.get('/:workspaceId', authMiddleware, getWorkspace)

export default workspaceRoutes
