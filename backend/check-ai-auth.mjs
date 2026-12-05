import 'dotenv/config'
import { createServer } from 'node:http'
import app from './src/app.ts'

const server = createServer(app)
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
if (!address || typeof address === 'string') throw new Error('Local test server did not start.')
try {
  const response = await fetch(`http://127.0.0.1:${address.port}/api/workspaces/000000000000000000000001/ai/conversations`)
  if (response.status !== 401) process.exitCode = 1
  console.log(JSON.stringify({ unauthenticatedRequest: response.status }))
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
}
