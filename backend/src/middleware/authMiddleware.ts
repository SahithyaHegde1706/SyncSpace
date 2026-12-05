import type { RequestHandler } from 'express'
import jwt from 'jsonwebtoken'

export interface AuthenticatedRequestContext {
  userId: string
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthenticatedRequestContext
  }
}

const objectIdPattern = /^[a-f\d]{24}$/i

function rejectAuthentication(response: Parameters<RequestHandler>[1], message: string): void {
  response.status(401).json({ success: false, message, error: { code: 'UNAUTHENTICATED', message, retryable: false } })
}

export const authMiddleware: RequestHandler = (request, response, next) => {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    const message = 'Authentication service is not configured.'
    response.status(500).json({ success: false, message, error: { code: 'AUTHENTICATION_UNAVAILABLE', message, retryable: true } })
    return
  }

  const authorization = request.get('Authorization')
  if (!authorization) {
    rejectAuthentication(response, 'Authorization header is required.')
    return
  }

  const parts = authorization.trim().split(/\s+/)
  if (parts[0]?.toLowerCase() !== 'bearer') {
    rejectAuthentication(response, 'Authorization header must use Bearer token format.')
    return
  }
  if (parts.length === 1 || !parts[1]) {
    rejectAuthentication(response, 'Bearer token is required.')
    return
  }
  if (parts.length !== 2) {
    rejectAuthentication(response, 'Authorization header must use Bearer token format.')
    return
  }

  try {
    const payload = jwt.verify(parts[1], secret, { algorithms: ['HS256'] })
    const currentTime = Math.floor(Date.now() / 1000)

    if (
      typeof payload !== 'object' ||
      payload === null ||
      typeof payload.exp !== 'number' ||
      payload.exp <= currentTime ||
      typeof payload.userId !== 'string' ||
      !objectIdPattern.test(payload.userId)
    ) {
      rejectAuthentication(response, 'Invalid authentication token.')
      return
    }

    request.auth = { userId: payload.userId }
    next()
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      rejectAuthentication(response, 'Authentication token has expired.')
      return
    }

    rejectAuthentication(response, 'Invalid authentication token.')
  }
}
