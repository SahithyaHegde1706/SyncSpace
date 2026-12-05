import type { RequestHandler } from 'express'
import mongoose from 'mongoose'
import { AIServiceError, sendAIError, sendAIHttpError } from '../ai/aiErrors.js'
import Project from '../models/Project.js'
import { generateConversationTaskSuggestions } from '../services/aiTaskSuggestions.js'
import { getWorkspaceAccess } from '../services/workspaceAccess.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fail(response: Parameters<RequestHandler>[1], status: number, message: string): void {
  sendAIHttpError(response, status, message)
}

const activeRequests = new Set<string>()

export const suggestWorkspaceConversationTasks: RequestHandler = async (request, response) => {
  const workspaceId = request.params.workspaceId
  if (typeof workspaceId !== 'string' || !mongoose.isObjectIdOrHexString(workspaceId)) {
    return fail(response, 400, 'Workspace ID is invalid.')
  }
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  if (!isRecord(request.body) || Object.keys(request.body).some((key) => !['source', 'projectId'].includes(key))) {
    return fail(response, 400, 'Select a workspace or project conversation to analyze.')
  }
  const source = request.body.source
  const suppliedProjectId = request.body.projectId
  if (source !== 'workspace' && source !== 'project') return fail(response, 400, 'Conversation source is invalid.')
  if (source === 'project' && (typeof suppliedProjectId !== 'string' || !mongoose.isObjectIdOrHexString(suppliedProjectId))) {
    return fail(response, 400, 'Project ID is invalid.')
  }
  if (source === 'workspace' && suppliedProjectId !== undefined) return fail(response, 400, 'Workspace conversation requests cannot include a project ID.')

  try {
    const access = await getWorkspaceAccess(workspaceId, userId)
    if (!access.workspace) return fail(response, 404, 'Workspace was not found.')
    if (!access.role) return fail(response, 403, 'You do not have access to this workspace.')
    const projectId = source === 'project' ? suppliedProjectId as string : undefined
    if (projectId) {
      const project = await Project.findOne({ _id: projectId, workspace: workspaceId }).select('_id')
      if (!project) return fail(response, 404, 'Project was not found in this workspace.')
    }
    const requestKey = `${workspaceId}:${userId}:${projectId ?? 'workspace'}`
    if (activeRequests.has(requestKey)) return fail(response, 409, 'Suggestions are already being generated for this conversation.')
    activeRequests.add(requestKey)
    try {
      const result = await generateConversationTaskSuggestions({ workspaceId, userId, ...(projectId ? { projectId } : {}), workspace: access.workspace })
      return response.status(200).json({ success: true, source, projectId: projectId ?? null, ...result })
    } finally {
      activeRequests.delete(requestKey)
    }
  } catch (error) {
    if (error instanceof AIServiceError) return sendAIError(response, error)
    return fail(response, 500, 'Unable to generate task suggestions right now. Please try again.')
  }
}
