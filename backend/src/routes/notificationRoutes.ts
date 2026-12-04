import { Router } from 'express'
import { listNotifications, markAllNotificationsRead, markNotificationRead, unreadNotificationCount } from '../controllers/notificationController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const notificationRoutes = Router()
notificationRoutes.use(authMiddleware)
notificationRoutes.get('/unread-count', unreadNotificationCount)
notificationRoutes.patch('/read-all', markAllNotificationsRead)
notificationRoutes.patch('/:notificationId/read', markNotificationRead)
notificationRoutes.get('/', listNotifications)

export default notificationRoutes
