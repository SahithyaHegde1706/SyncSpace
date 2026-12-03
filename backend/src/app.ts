import cors from 'cors'
import express from 'express'

const app = express()

const frontendOrigin = process.env.FRONTEND_URL ?? 'http://localhost:5173'

app.use(cors({ origin: frontendOrigin }))
app.use(express.json())

app.get('/api/health', (_request, response) => {
  response.status(200).json({
    status: 'ok',
    message: 'SyncSpace API is running',
  })
})

export default app
