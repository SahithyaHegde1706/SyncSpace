import { Router } from 'express'
import { getCurrentUser, login, signup } from '../controllers/authController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const authRoutes = Router()

authRoutes.post('/signup', signup)
authRoutes.post('/login', login)
authRoutes.get('/me', authMiddleware, getCurrentUser)

export default authRoutes
