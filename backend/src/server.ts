import 'dotenv/config'
import { createServer } from 'node:http'
import app from './app.js'
import { connectDatabase } from './config/database.js'
import { initializeSocketServer } from './realtime/socketServer.js'
import { startAttachmentCleanup } from './services/attachmentCleanup.js'

const parsedPort = Number.parseInt(process.env.PORT ?? '5000', 10)
const port = Number.isNaN(parsedPort) ? 5000 : parsedPort

async function startServer(): Promise<void> {
  try {
    await connectDatabase()
    startAttachmentCleanup()
    const httpServer = createServer(app)
    initializeSocketServer(httpServer)
    httpServer.listen(port, () => {
      console.log(`SyncSpace API listening on port ${port}`)
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`Failed to start SyncSpace API: ${message}`)
    process.exit(1)
  }
}

void startServer()
