import { Router } from 'express'
import {
  deleteProject,
  getProject,
  updateProject,
} from '../controllers/projectController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const projectRoutes = Router()

projectRoutes.get('/:projectId', authMiddleware, getProject)
projectRoutes.patch('/:projectId', authMiddleware, updateProject)
projectRoutes.delete('/:projectId', authMiddleware, deleteProject)

export default projectRoutes
