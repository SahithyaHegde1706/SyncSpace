import { Router } from 'express'
import { getCurrentUser, login, signup, updateProfile } from '../controllers/authController.js'
import { authMiddleware } from '../middleware/authMiddleware.js'

const authRoutes = Router()

authRoutes.post('/signup', signup)
authRoutes.post('/login', login)
authRoutes.get('/me', authMiddleware, getCurrentUser)
authRoutes.patch('/profile', authMiddleware, updateProfile)

export default authRoutes
