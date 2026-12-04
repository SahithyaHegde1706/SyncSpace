import { Router } from 'express'
import { createWorkspace } from '../controllers/workspaceController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const workspaceRoutes = Router()

workspaceRoutes.post('/', authMiddleware, createWorkspace)

export default workspaceRoutes
