import { Router } from 'express'
import { deleteTask, getTask, updateTask } from '../controllers/taskController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const taskRoutes = Router()

taskRoutes.get('/:taskId', authMiddleware, getTask)
taskRoutes.patch('/:taskId', authMiddleware, updateTask)
taskRoutes.delete('/:taskId', authMiddleware, deleteTask)

export default taskRoutes
