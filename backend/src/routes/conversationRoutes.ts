import { Router } from 'express'
import { getConversationUnreadCounts } from '../controllers/conversationReadController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const conversationRoutes = Router()

conversationRoutes.get('/unread-counts', authMiddleware, getConversationUnreadCounts)

export default conversationRoutes
