import { Router } from 'express'
import {
  deleteProject,
  getProject,
  updateProject,
} from '../controllers/projectController.js'
import { createTask, listTasks } from '../controllers/taskController.js'
import { listProjectMessages, sendProjectMessage } from '../controllers/messageController.js'
import { getProjectConversationReaders, markProjectMessagesRead } from '../controllers/conversationReadController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const projectRoutes = Router()

projectRoutes.post('/:projectId/tasks', authMiddleware, createTask)
projectRoutes.get('/:projectId/tasks', authMiddleware, listTasks)
projectRoutes.post('/:projectId/messages', authMiddleware, sendProjectMessage)
projectRoutes.get('/:projectId/messages', authMiddleware, listProjectMessages)
projectRoutes.post('/:projectId/messages/read', authMiddleware, markProjectMessagesRead)
projectRoutes.get('/:projectId/messages/readers', authMiddleware, getProjectConversationReaders)
projectRoutes.get('/:projectId', authMiddleware, getProject)
projectRoutes.patch('/:projectId', authMiddleware, updateProject)
projectRoutes.delete('/:projectId', authMiddleware, deleteProject)

export default projectRoutes
