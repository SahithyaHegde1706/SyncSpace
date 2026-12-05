import type { RequestHandler } from 'express'
import mongoose from 'mongoose'
import { AIServiceError, sendAIError, sendAIHttpError } from '../ai/aiErrors.js'
import { isWorkspaceSearchType, searchWorkspace, workspaceSearchTypes } from '../services/workspaceSearch.js'

function fail(response: Parameters<RequestHandler>[1], status: number, message: string) {
  sendAIHttpError(response, status, message)
}

export const searchWorkspaceContent: RequestHandler = async (request, response) => {
  const workspaceId = typeof request.params.workspaceId === 'string' ? request.params.workspaceId : ''
  if (!mongoose.isObjectIdOrHexString(workspaceId)) { fail(response, 400, 'Workspace ID is invalid.'); return }
  if (!request.auth?.userId) { fail(response, 401, 'Authentication is required.'); return }
  const body = request.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) { fail(response, 400, 'Request body must be an object.'); return }
  const keys = Object.keys(body)
  if (keys.some((key) => !['query', 'types', 'limit', 'synthesizeAnswer'].includes(key))) { fail(response, 400, 'Request contains unsupported fields.'); return }
  if (typeof body.query !== 'string' || !body.query.trim() || body.query.trim().length > 500) { fail(response, 400, 'Search query must be between 1 and 500 characters.'); return }
  if (body.types !== undefined && (!Array.isArray(body.types) || !body.types.length || body.types.some((type: unknown) => !isWorkspaceSearchType(type)))) {
    fail(response, 400, `Content types must be selected from: ${workspaceSearchTypes.join(', ')}.`); return
  }
  if (body.limit !== undefined && (!Number.isInteger(body.limit) || body.limit < 1 || body.limit > 30)) { fail(response, 400, 'Result limit must be an integer from 1 to 30.'); return }
  if (body.synthesizeAnswer !== undefined && typeof body.synthesizeAnswer !== 'boolean') { fail(response, 400, 'synthesizeAnswer must be a boolean.'); return }
  try {
    const result = await searchWorkspace({ workspaceId, userId: request.auth.userId, query: body.query.trim(), ...(body.types ? { types: body.types } : {}), ...(body.limit ? { limit: body.limit } : {}), synthesizeAnswer: body.synthesizeAnswer === true })
    response.status(200).json({ success: true, ...result })
  } catch (error) {
    if (error instanceof AIServiceError) { sendAIError(response, error); return }
    const status = typeof error === 'object' && error !== null && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500
    const message = status === 500 ? 'Workspace search could not be completed.' : error instanceof Error ? error.message : 'Workspace search could not be completed.'
    fail(response, status, message)
  }
}
