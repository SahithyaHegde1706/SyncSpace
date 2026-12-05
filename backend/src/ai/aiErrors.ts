export type AIErrorCode =
  | 'AI_NOT_CONFIGURED'
  | 'AI_INVALID_REQUEST'
  | 'AI_USAGE_LIMIT'
  | 'AI_USAGE_UNAVAILABLE'
  | 'AI_WORKSPACE_NOT_FOUND'
  | 'AI_WORKSPACE_FORBIDDEN'
  | 'AI_RESPONSE_TOO_LARGE'
  | 'AI_RATE_LIMITED'
  | 'AI_TIMEOUT'
  | 'AI_PROVIDER_UNAVAILABLE'
  | 'AI_PROVIDER_ERROR'

export class AIServiceError extends Error {
  constructor(
    public readonly code: AIErrorCode,
    public readonly statusCode: number,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message)
    this.name = 'AIServiceError'
  }
}

export function aiErrorPayload(error: unknown): { statusCode: number; body: { success: false; message: string; error: { code: string; message: string; retryable: boolean; retryAfterSeconds?: number } }; retryAfterSeconds?: number } {
  const safe = error instanceof AIServiceError
    ? error
    : new AIServiceError('AI_PROVIDER_ERROR', 500, 'The AI request could not be completed. Please try again.')
  const retryable = safe.statusCode === 429 || safe.statusCode === 503 || safe.statusCode === 504
  return {
    statusCode: safe.statusCode,
    ...(safe.retryAfterSeconds ? { retryAfterSeconds: safe.retryAfterSeconds } : {}),
    body: {
      success: false,
      message: safe.message,
      error: { code: safe.code, message: safe.message, retryable, ...(safe.retryAfterSeconds ? { retryAfterSeconds: safe.retryAfterSeconds } : {}) },
    },
  }
}

export function sendAIError(response: { status: (code: number) => { setHeader?: (name: string, value: string) => unknown; json: (body: unknown) => unknown } }, error: unknown): void {
  const payload = aiErrorPayload(error)
  const result = response.status(payload.statusCode)
  if (payload.retryAfterSeconds && result.setHeader) result.setHeader('Retry-After', String(payload.retryAfterSeconds))
  result.json(payload.body)
}

export function sendAIHttpError(response: { status: (code: number) => { json: (body: unknown) => unknown } }, statusCode: number, message: string): void {
  const code = statusCode === 400 ? 'AI_INVALID_REQUEST'
    : statusCode === 401 ? 'AI_UNAUTHENTICATED'
      : statusCode === 403 ? 'AI_WORKSPACE_FORBIDDEN'
        : statusCode === 404 ? 'AI_WORKSPACE_NOT_FOUND'
          : statusCode === 409 ? 'AI_CONFLICT'
            : statusCode === 429 ? 'AI_USAGE_LIMIT'
              : statusCode >= 500 ? 'AI_INTERNAL_ERROR' : 'AI_REQUEST_FAILED'
  const retryable = statusCode === 429 || statusCode === 503 || statusCode === 504
  response.status(statusCode).json({ success: false, message, error: { code, message, retryable } })
}

export function mapGeminiError(error: unknown): AIServiceError {
  if (error instanceof AIServiceError) return error

  if (error instanceof Error && /timeout|timed out|abort/i.test(`${error.name} ${error.message}`)) {
    return new AIServiceError('AI_TIMEOUT', 504, 'The AI provider request timed out. Please try again.')
  }
  if (error instanceof TypeError) {
    return new AIServiceError('AI_PROVIDER_UNAVAILABLE', 503, 'The AI provider is temporarily unavailable.')
  }

  const status = typeof error === 'object' && error !== null && 'status' in error
    && typeof error.status === 'number'
    ? error.status
    : null

  if (status === 429) {
    return new AIServiceError('AI_RATE_LIMITED', 429, 'The AI provider is rate limited. Please try again shortly.', 60)
  }
  if (status === 408) {
    return new AIServiceError('AI_TIMEOUT', 504, 'The AI provider request timed out. Please try again.')
  }
  if (status !== null && status >= 500) {
    return new AIServiceError('AI_PROVIDER_UNAVAILABLE', 503, 'The AI provider is temporarily unavailable.')
  }

  return new AIServiceError('AI_PROVIDER_ERROR', 502, 'The AI provider could not complete the request.')
}
