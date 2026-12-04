import { Router } from 'express'
import {
  deleteProject,
  getProject,
  updateProject,
} from '../controllers/projectController.js'
import { createTask, listTasks } from '../controllers/taskController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const projectRoutes = Router()

projectRoutes.post('/:projectId/tasks', authMiddleware, createTask)
projectRoutes.get('/:projectId/tasks', authMiddleware, listTasks)
projectRoutes.get('/:projectId', authMiddleware, getProject)
projectRoutes.patch('/:projectId', authMiddleware, updateProject)
projectRoutes.delete('/:projectId', authMiddleware, deleteProject)

export default projectRoutes
