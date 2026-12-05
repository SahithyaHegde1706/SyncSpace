import cors from 'cors'
import express, { type ErrorRequestHandler } from 'express'
import authRoutes from './routes/authRoutes.js'
import conversationRoutes from './routes/conversationRoutes.js'
import notificationRoutes from './routes/notificationRoutes.js'
import messageRoutes from './routes/messageRoutes.js'
import projectRoutes from './routes/projectRoutes.js'
import taskRoutes from './routes/taskRoutes.js'
import workspaceRoutes from './routes/workspaceRoutes.js'

const app = express()

const frontendOrigin = process.env.FRONTEND_URL ?? 'http://localhost:5173'

app.use(cors({ origin: frontendOrigin }))
app.use(express.json())
app.use('/api/auth', authRoutes)
app.use('/api/notifications', notificationRoutes)
app.use('/api/conversations', conversationRoutes)
app.use('/api/messages', messageRoutes)
app.use('/api/workspaces', workspaceRoutes)
app.use('/api/projects', projectRoutes)
app.use('/api/tasks', taskRoutes)

app.get('/api/health', (_request, response) => {
  response.status(200).json({
    status: 'ok',
    message: 'SyncSpace API is running',
  })
})

const handleApiError: ErrorRequestHandler = (error, _request, response, _next) => {
  void _next

  if (
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    error.type === 'entity.parse.failed'
  ) {
    const message = 'Request body must contain valid JSON.'
    response.status(400).json({ success: false, message, error: { code: 'INVALID_REQUEST', message, retryable: false } })
    return
  }

  // Error objects from body parsers may retain request bodies; never write them to logs.
  console.error('Unhandled API error:', error instanceof Error ? error.name : 'UnknownError')
  const message = 'An unexpected server error occurred.'
  response.status(500).json({ success: false, message, error: { code: 'INTERNAL_ERROR', message, retryable: true } })
}

app.use(handleApiError)

export default app
