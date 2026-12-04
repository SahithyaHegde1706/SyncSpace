import { Router } from 'express'
import { deleteMessage, editMessage } from '../controllers/messageController.js'
import { getMessageReaders } from '../controllers/conversationReadController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const messageRoutes = Router()

messageRoutes.get('/:messageId/readers', authMiddleware, getMessageReaders)
messageRoutes.patch('/:messageId', authMiddleware, editMessage)
messageRoutes.delete('/:messageId', authMiddleware, deleteMessage)

export default messageRoutes
