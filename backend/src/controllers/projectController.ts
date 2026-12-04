import type { RequestHandler } from 'express'
import mongoose from 'mongoose'
import Project, {
  type ProjectDocument,
  type ProjectPriority,
  type ProjectStatus,
} from '../models/Project.js'
import { canManageWorkspace, getWorkspaceAccess } from '../services/workspaceAccess.js'
import { publishProjectEvent } from '../realtime/socketServer.js'
import { recordActivity } from '../services/activityService.js'

interface ProjectBody {
  name?: unknown
  description?: unknown
  status?: unknown
  priority?: unknown
  startDate?: unknown
  dueDate?: unknown
}

interface ProjectResponse {
  id: string
  name: string
  description: string | null
  workspace: string
  createdBy: string
  status: ProjectStatus
  priority: ProjectPriority
  startDate: Date | null
  dueDate: Date | null
  createdAt: Date
  updatedAt: Date
}

interface SuccessResponse {
  success: true
  message?: string
  project?: ProjectResponse
  projects?: ProjectResponse[]
}

interface ErrorResponse {
  success: false
  message: string
}

interface ProjectUpdateFields {
  name?: string
  description?: string
  status?: ProjectStatus
  priority?: ProjectPriority
  startDate?: Date | null
  dueDate?: Date | null
}

type ProjectInputResult =
  | { ok: true; value: ProjectUpdateFields }
  | { ok: false; message: string }

const projectStatuses = new Set<ProjectStatus>(['planning', 'active', 'on-hold', 'completed'])
const projectPriorities = new Set<ProjectPriority>(['low', 'medium', 'high'])
const writableProjectFields = new Set([
  'name',
  'description',
  'status',
  'priority',
  'startDate',
  'dueDate',
])
const isoDatePattern = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/

function parseProjectDate(value: unknown, field: string, allowClear: boolean):
  | { ok: true; value: Date | null }
  | { ok: false; message: string } {
  if (value === null && allowClear) return { ok: true, value: null }
  if (typeof value !== 'string' || !isoDatePattern.test(value)) {
    return { ok: false, message: `${field} must be an ISO date or timestamp.` }
  }

  const parsedDate = new Date(value)
  if (Number.isNaN(parsedDate.getTime())) {
    return { ok: false, message: `${field} must be a valid date.` }
  }
  if (!value.includes('T') && parsedDate.toISOString().slice(0, 10) !== value) {
    return { ok: false, message: `${field} must be a valid calendar date.` }
  }

  return { ok: true, value: parsedDate }
}

function parseProjectInput(body: unknown, requireName: boolean, allowClear: boolean): ProjectInputResult {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, message: 'A project object is required.' }
  }

  const values = body as Record<string, unknown>
  if (Object.keys(values).some((field) => !writableProjectFields.has(field))) {
    return {
      ok: false,
      message: 'Only name, description, status, priority, startDate, and dueDate can be provided.',
    }
  }
  if (requireName && !('name' in values)) {
    return { ok: false, message: 'Project name is required.' }
  }
  if (Object.keys(values).length === 0) {
    return { ok: false, message: 'At least one project field must be provided.' }
  }

  const parsed: ProjectUpdateFields = {}
  if ('name' in values) {
    if (typeof values.name !== 'string') {
      return { ok: false, message: 'Project name must be a string.' }
    }
    const name = values.name.trim()
    if (!name || name.length > 100) {
      return { ok: false, message: 'Project name must be between 1 and 100 characters.' }
    }
    parsed.name = name
  }

  if ('description' in values) {
    if (values.description === null && allowClear) {
      parsed.description = undefined
    } else if (typeof values.description !== 'string') {
      return { ok: false, message: 'Project description must be a string.' }
    } else {
      const description = values.description.trim()
      if (description.length > 2000) {
        return { ok: false, message: 'Project description must be at most 2000 characters.' }
      }
      parsed.description = description || undefined
    }
  }

  if ('status' in values) {
    if (typeof values.status !== 'string' || !projectStatuses.has(values.status as ProjectStatus)) {
      return { ok: false, message: 'Project status is invalid.' }
    }
    parsed.status = values.status as ProjectStatus
  }

  if ('priority' in values) {
    if (typeof values.priority !== 'string' || !projectPriorities.has(values.priority as ProjectPriority)) {
      return { ok: false, message: 'Project priority is invalid.' }
    }
    parsed.priority = values.priority as ProjectPriority
  }

  for (const field of ['startDate', 'dueDate'] as const) {
    if (field in values) {
      const dateResult = parseProjectDate(values[field], field, allowClear)
      if (!dateResult.ok) return dateResult
      parsed[field] = dateResult.value
    }
  }

  return { ok: true, value: parsed }
}

function toProjectResponse(project: ProjectDocument): ProjectResponse {
  return {
    id: project.id,
    name: project.name,
    description: project.description ?? null,
    workspace: project.workspace.toString(),
    createdBy: project.createdBy.toString(),
    status: project.status,
    priority: project.priority,
    startDate: project.startDate ?? null,
    dueDate: project.dueDate ?? null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  }
}

function invalidProjectId(projectId: string): boolean {
  return !mongoose.isObjectIdOrHexString(projectId)
}

function isValidationError(error: unknown): boolean {
  return (
    error instanceof mongoose.Error.ValidationError ||
    error instanceof mongoose.Error.CastError
  )
}

export const createProject: RequestHandler<
  { workspaceId: string },
  SuccessResponse | ErrorResponse,
  ProjectBody
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { workspaceId } = request.params
  if (invalidProjectId(workspaceId)) {
    response.status(400).json({ success: false, message: 'Workspace ID is invalid.' })
    return
  }

  const parsedInput = parseProjectInput(request.body, true, false)
  if (!parsedInput.ok) {
    response.status(400).json({ success: false, message: parsedInput.message })
    return
  }

  try {
    const { workspace, role } = await getWorkspaceAccess(workspaceId, authenticatedUser.userId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Workspace was not found.' })
      return
    }
    if (!canManageWorkspace(role)) {
      response.status(403).json({ success: false, message: 'Only workspace owners and admins can create projects.' })
      return
    }

    const input = parsedInput.value
    const project = new Project({
      name: input.name,
      ...(input.description === undefined ? {} : { description: input.description }),
      ...(input.status === undefined ? {} : { status: input.status }),
      ...(input.priority === undefined ? {} : { priority: input.priority }),
      ...(input.startDate === undefined ? {} : { startDate: input.startDate }),
      ...(input.dueDate === undefined ? {} : { dueDate: input.dueDate }),
      workspace: workspace._id,
      createdBy: authenticatedUser.userId,
    })
    await project.save()
    publishProjectEvent('project:created', workspace.id, { project: toProjectResponse(project) })
    await recordActivity({
      actorId: authenticatedUser.userId,
      recipientIds: workspace.members.map((member) => member.user.toString()),
      workspaceId: workspace.id,
      projectId: project.id,
      type: 'project-created',
      message: `Created project “${project.name}”.`,
      sourceId: project.id,
    })

    response.status(201).json({
      success: true,
      message: 'Project created successfully.',
      project: toProjectResponse(project),
    })
  } catch (error) {
    if (isValidationError(error)) {
      response.status(400).json({ success: false, message: 'Project data is invalid.' })
      return
    }

    console.error('Project creation failed:', error)
    response.status(500).json({ success: false, message: 'Unable to create the project right now.' })
  }
}

export const listWorkspaceProjects: RequestHandler<
  { workspaceId: string },
  SuccessResponse | ErrorResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { workspaceId } = request.params
  if (invalidProjectId(workspaceId)) {
    response.status(400).json({ success: false, message: 'Workspace ID is invalid.' })
    return
  }

  let status: ProjectStatus | undefined
  if (request.query.status !== undefined) {
    if (typeof request.query.status !== 'string' || !projectStatuses.has(request.query.status as ProjectStatus)) {
      response.status(400).json({ success: false, message: 'Project status filter is invalid.' })
      return
    }
    status = request.query.status as ProjectStatus
  }

  let priority: ProjectPriority | undefined
  if (request.query.priority !== undefined) {
    if (typeof request.query.priority !== 'string' || !projectPriorities.has(request.query.priority as ProjectPriority)) {
      response.status(400).json({ success: false, message: 'Project priority filter is invalid.' })
      return
    }
    priority = request.query.priority as ProjectPriority
  }

  try {
    const { workspace, role } = await getWorkspaceAccess(workspaceId, authenticatedUser.userId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Workspace was not found.' })
      return
    }
    if (!role) {
      response.status(403).json({ success: false, message: 'You are not a member of this workspace.' })
      return
    }

    const filter = {
      workspace: workspace._id,
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
    }
    const projects = await Project.find(filter).sort({ createdAt: -1 })

    response.status(200).json({
      success: true,
      projects: projects.map((project) => toProjectResponse(project)),
    })
  } catch (error) {
    console.error('Project listing failed:', error)
    response.status(500).json({ success: false, message: 'Unable to retrieve projects right now.' })
  }
}

export const getProject: RequestHandler<
  { projectId: string },
  SuccessResponse | ErrorResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { projectId } = request.params
  if (invalidProjectId(projectId)) {
    response.status(400).json({ success: false, message: 'Project ID is invalid.' })
    return
  }

  try {
    const project = await Project.findById(projectId)
    if (!project) {
      response.status(404).json({ success: false, message: 'Project was not found.' })
      return
    }

    const { workspace, role } = await getWorkspaceAccess(project.workspace.toString(), authenticatedUser.userId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Project workspace was not found.' })
      return
    }
    if (!role) {
      response.status(403).json({ success: false, message: 'You are not a member of this workspace.' })
      return
    }

    response.status(200).json({ success: true, project: toProjectResponse(project) })
  } catch (error) {
    console.error('Project retrieval failed:', error)
    response.status(500).json({ success: false, message: 'Unable to retrieve the project right now.' })
  }
}

export const updateProject: RequestHandler<
  { projectId: string },
  SuccessResponse | ErrorResponse,
  ProjectBody
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { projectId } = request.params
  if (invalidProjectId(projectId)) {
    response.status(400).json({ success: false, message: 'Project ID is invalid.' })
    return
  }

  const parsedInput = parseProjectInput(request.body, false, true)
  if (!parsedInput.ok) {
    response.status(400).json({ success: false, message: parsedInput.message })
    return
  }

  try {
    const project = await Project.findById(projectId)
    if (!project) {
      response.status(404).json({ success: false, message: 'Project was not found.' })
      return
    }

    const { workspace, role } = await getWorkspaceAccess(project.workspace.toString(), authenticatedUser.userId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Project workspace was not found.' })
      return
    }
    if (!canManageWorkspace(role)) {
      response.status(403).json({ success: false, message: 'Only workspace owners and admins can update projects.' })
      return
    }

    const updates = parsedInput.value
    if ('name' in updates) project.name = updates.name as string
    if ('description' in updates) project.description = updates.description
    if ('status' in updates) project.status = updates.status as ProjectStatus
    if ('priority' in updates) project.priority = updates.priority as ProjectPriority
    if ('startDate' in updates) project.startDate = updates.startDate ?? undefined
    if ('dueDate' in updates) project.dueDate = updates.dueDate ?? undefined
    await project.save()
    publishProjectEvent('project:updated', workspace.id, { project: toProjectResponse(project) })
    await recordActivity({
      actorId: authenticatedUser.userId,
      recipientIds: workspace.members.map((member) => member.user.toString()),
      workspaceId: workspace.id,
      projectId: project.id,
      type: 'project-updated',
      message: `Updated project “${project.name}”.`,
      sourceId: `${project.id}:${project.updatedAt.toISOString()}`,
    })

    response.status(200).json({
      success: true,
      message: 'Project updated successfully.',
      project: toProjectResponse(project),
    })
  } catch (error) {
    if (isValidationError(error)) {
      response.status(400).json({ success: false, message: 'Project data is invalid.' })
      return
    }

    console.error('Project update failed:', error)
    response.status(500).json({ success: false, message: 'Unable to update the project right now.' })
  }
}

export const deleteProject: RequestHandler<
  { projectId: string },
  SuccessResponse | ErrorResponse
> = async (request, response) => {
  const authenticatedUser = request.auth
  if (!authenticatedUser) {
    response.status(401).json({ success: false, message: 'Authentication is required.' })
    return
  }

  const { projectId } = request.params
  if (invalidProjectId(projectId)) {
    response.status(400).json({ success: false, message: 'Project ID is invalid.' })
    return
  }

  try {
    const project = await Project.findById(projectId)
    if (!project) {
      response.status(404).json({ success: false, message: 'Project was not found.' })
      return
    }

    const { workspace, role } = await getWorkspaceAccess(project.workspace.toString(), authenticatedUser.userId)
    if (!workspace) {
      response.status(404).json({ success: false, message: 'Project workspace was not found.' })
      return
    }
    if (!canManageWorkspace(role)) {
      response.status(403).json({ success: false, message: 'Only workspace owners and admins can delete projects.' })
      return
    }

    await project.deleteOne()
    publishProjectEvent('project:deleted', workspace.id, { projectId: project.id })
    response.status(200).json({ success: true, message: 'Project deleted successfully.' })
  } catch (error) {
    console.error('Project deletion failed:', error)
    response.status(500).json({ success: false, message: 'Unable to delete the project right now.' })
  }
}
