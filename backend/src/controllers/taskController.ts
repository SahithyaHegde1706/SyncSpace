import type { RequestHandler } from 'express'
import { createHash } from 'node:crypto'
import mongoose, { Types } from 'mongoose'
import Project, { type ProjectDocument } from '../models/Project.js'
import Task, { type TaskDocument, type TaskPriority, type TaskStatus } from '../models/Task.js'
import User from '../models/User.js'
import type { WorkspaceDocument } from '../models/Workspace.js'
import { canManageWorkspace, getWorkspaceAccess } from '../services/workspaceAccess.js'
import { publishTaskDeleted, publishTaskEvent } from '../realtime/socketServer.js'
import { recordActivity } from '../services/activityService.js'

const statuses: TaskStatus[] = ['todo', 'in-progress', 'in-review', 'completed']
const priorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent']
const mutableFields = ['title', 'description', 'assignees', 'status', 'priority', 'startDate', 'dueDate']

type Input = Record<string, unknown>

function routeParam(value: string | string[] | undefined): string | null {
  return typeof value === 'string' ? value : null
}

function isObject(value: unknown): value is Input {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseDate(value: unknown): Date | undefined | null {
  if (value === null || value === '') return undefined
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)) return null
  const datePart = value.slice(0, 10)
  const calendarDate = new Date(`${datePart}T00:00:00.000Z`)
  if (Number.isNaN(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== datePart) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function validateFields(input: Input, creation = false): string | null {
  const unknown = Object.keys(input).find((key) => !mutableFields.includes(key))
  if (unknown) return `Field "${unknown}" cannot be updated.`
  if (creation && (typeof input.title !== 'string' || !input.title.trim())) return 'A non-empty title is required.'
  if (input.title !== undefined && (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 150)) {
    return 'Title must contain 1 to 150 characters.'
  }
  if (input.description !== undefined && input.description !== null && (typeof input.description !== 'string' || input.description.trim().length > 3000)) {
    return 'Description must be 3000 characters or fewer.'
  }
  if (input.status !== undefined && !statuses.includes(input.status as TaskStatus)) return 'Invalid task status.'
  if (input.priority !== undefined && !priorities.includes(input.priority as TaskPriority)) return 'Invalid task priority.'
  for (const key of ['startDate', 'dueDate']) {
    if (input[key] !== undefined && input[key] !== null && input[key] !== '' && parseDate(input[key]) === null) {
      return `Invalid ${key}.`
    }
  }
  if (input.assignees !== undefined) {
    if (!Array.isArray(input.assignees) || input.assignees.some((id) => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id))) {
      return 'Assignees must be an array of valid user IDs.'
    }
    const ids = input.assignees as string[]
    if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) return 'Duplicate assignees are not allowed.'
  }
  return null
}

function applyFields(task: TaskDocument, input: Input): void {
  if (input.title !== undefined) task.title = (input.title as string).trim()
  if (input.description !== undefined) task.description = typeof input.description === 'string' ? input.description.trim() : undefined
  if (input.assignees !== undefined) task.assignees = (input.assignees as string[]).map((id) => new Types.ObjectId(id))
  if (input.status !== undefined) task.status = input.status as TaskStatus
  if (input.priority !== undefined) task.priority = input.priority as TaskPriority
  for (const key of ['startDate', 'dueDate'] as const) {
    if (input[key] !== undefined) task[key] = parseDate(input[key]) ?? undefined
  }
}

function publicTask(task: TaskDocument) {
  return {
    id: task.id,
    title: task.title,
    description: task.description ?? null,
    project: task.project.toString(),
    createdBy: task.createdBy.toString(),
    assignees: task.assignees.map((id) => id.toString()),
    status: task.status,
    priority: task.priority,
    startDate: task.startDate ?? null,
    dueDate: task.dueDate ?? null,
    completedAt: task.completedAt ?? null,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  }
}

function validationError(error: unknown): boolean {
  return error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError
}

function fail(response: Parameters<RequestHandler>[1], status: number, message: string): void {
  response.status(status).json({ success: false, message })
}

type AccessError = 'invalid-project' | 'missing-project' | 'missing-workspace' | 'forbidden'
type ProjectAccessResult =
  | { error: AccessError }
  | { project: ProjectDocument; workspace: WorkspaceDocument; role: NonNullable<Awaited<ReturnType<typeof getWorkspaceAccess>>['role']> }

async function loadProjectAccess(projectId: string, userId: string): Promise<ProjectAccessResult> {
  if (!mongoose.isObjectIdOrHexString(projectId)) return { error: 'invalid-project' as const }
  const project = await Project.findById(projectId)
  if (!project) return { error: 'missing-project' as const }
  const access = await getWorkspaceAccess(project.workspace.toString(), userId)
  if (!access.workspace) return { error: 'missing-workspace' as const }
  if (!access.role) return { error: 'forbidden' as const }
  return { project, workspace: access.workspace, role: access.role }
}

function accessFailure(response: Parameters<RequestHandler>[1], error: string): void {
  if (error === 'invalid-project') fail(response, 400, 'Invalid project ID.')
  else if (error === 'missing-project' || error === 'missing-workspace') fail(response, 404, 'Project not found.')
  else fail(response, 403, 'You do not have access to this workspace.')
}

async function validateAssignees(ids: string[], workspace: WorkspaceDocument) {
  const members = new Set(workspace.members.map((member) => member.user.toString()))
  const uniqueIds = [...new Set(ids.map((id) => id.toLowerCase()))]
  const existing = await User.find({ _id: { $in: uniqueIds } }).select('_id').lean()
  const existingIds = new Set(existing.map((user) => user._id.toString()))
  return uniqueIds.every((id) => members.has(id) && existingIds.has(id))
}

export const createTask: RequestHandler = async (request, response) => {
  let idempotencyKey: string | undefined
  let meetingActionKey: string | undefined
  let creationFingerprint: string | undefined
  try {
    const projectId = routeParam(request.params.projectId)
    if (!projectId) return fail(response, 400, 'Invalid project ID.')
    const access = await loadProjectAccess(projectId, request.auth!.userId)
    if ('error' in access) return accessFailure(response, access.error)
    const expectedWorkspaceId = request.get('X-Workspace-Id')
    if (expectedWorkspaceId !== undefined) {
      if (!mongoose.isObjectIdOrHexString(expectedWorkspaceId) || access.workspace.id.toLowerCase() !== expectedWorkspaceId.toLowerCase()) {
        return fail(response, 400, 'Project must belong to the selected workspace.')
      }
    }
    if (!canManageWorkspace(access.role)) return fail(response, 403, 'Only workspace owners and admins can create tasks.')
    if (!isObject(request.body)) return fail(response, 400, 'Request body must be an object.')
    const invalid = validateFields(request.body, true)
    if (invalid) return fail(response, 400, invalid)
    const suppliedKey = request.get('Idempotency-Key')
    const suppliedMeetingActionKey = request.get('X-Meeting-Action-Key')
    if (suppliedMeetingActionKey !== undefined) {
      if (!/^[a-f\d]{24}_[a-f\d-]{36}$/i.test(suppliedMeetingActionKey) || suppliedKey === undefined) return fail(response, 400, 'Meeting action idempotency key is invalid.')
      meetingActionKey = suppliedMeetingActionKey.toLowerCase()
    }
    if (suppliedKey !== undefined) {
      if (!/^[a-zA-Z0-9_-]{8,100}$/.test(suppliedKey)) return fail(response, 400, 'Idempotency-Key is invalid.')
      idempotencyKey = suppliedKey
      const normalizedFields = {
        projectId: access.project.id,
        title: (request.body.title as string).trim(),
        description: typeof request.body.description === 'string' ? request.body.description.trim() : '',
        assignees: Array.isArray(request.body.assignees) ? [...request.body.assignees as string[]].sort() : [],
        status: request.body.status ?? 'todo',
        priority: request.body.priority ?? 'medium',
        startDate: parseDate(request.body.startDate)?.toISOString() ?? '',
        dueDate: parseDate(request.body.dueDate)?.toISOString() ?? '',
      }
      creationFingerprint = createHash('sha256').update(JSON.stringify(normalizedFields)).digest('hex')
    }
    if (request.body.assignees && !await validateAssignees(request.body.assignees as string[], access.workspace)) {
      return fail(response, 400, 'Every assignee must be an existing member of this workspace.')
    }
    if (idempotencyKey && creationFingerprint) {
      const existingTask = await Task.findOne({ createdBy: request.auth!.userId, creationRequestKey: idempotencyKey }).select('+creationRequestFingerprint')
      if (existingTask) {
        if (existingTask.creationRequestFingerprint !== creationFingerprint) return fail(response, 409, 'This task request key was already used for different task details.')
        return response.status(200).json({ success: true, message: 'This task was already created.', task: publicTask(existingTask) })
      }
    }
    if (meetingActionKey && creationFingerprint) {
      const existingTask = await Task.findOne({ meetingActionKey }).select('+creationRequestFingerprint')
      if (existingTask) {
        if (existingTask.creationRequestFingerprint !== creationFingerprint) return fail(response, 409, 'This meeting action was already approved with different task details.')
        return response.status(200).json({ success: true, message: 'This meeting action task was already created.', task: publicTask(existingTask) })
      }
    }
    const task = new Task({
      project: access.project._id,
      createdBy: new Types.ObjectId(request.auth!.userId),
      assignees: [],
      ...(idempotencyKey ? { creationRequestKey: idempotencyKey, creationRequestFingerprint: creationFingerprint } : {}),
      ...(meetingActionKey ? { meetingActionKey } : {}),
    })
    applyFields(task, request.body)
    if (task.status === 'completed') task.completedAt = new Date()
    await task.save()
    const taskPayload = { task: publicTask(task), taskId: task.id, projectId: access.project.id, workspaceId: access.workspace.id }
    publishTaskEvent('task:created', taskPayload)
    if (task.assignees.length) publishTaskEvent('task:assigned', taskPayload)
    await recordActivity({
      actorId: request.auth!.userId,
      recipientIds: access.workspace.members.map((member) => member.user.toString()),
      workspaceId: access.workspace.id,
      projectId: access.project.id,
      taskId: task.id,
      type: 'task-created',
      message: `Created task “${task.title}”.`,
      sourceId: task.id,
    })
    if (task.assignees.length) await recordActivity({
      actorId: request.auth!.userId,
      recipientIds: task.assignees.map((id) => id.toString()),
      workspaceId: access.workspace.id,
      projectId: access.project.id,
      taskId: task.id,
      type: 'task-assigned',
      message: `Assigned you to “${task.title}”.`,
      sourceId: task.id,
    })
    return response.status(201).json({ success: true, task: publicTask(task) })
  } catch (error) {
    if (validationError(error)) return fail(response, 400, 'Task data is invalid.')
    if (idempotencyKey && creationFingerprint && typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const existingTask = await Task.findOne({ createdBy: request.auth!.userId, creationRequestKey: idempotencyKey }).select('+creationRequestFingerprint')
      if (existingTask?.creationRequestFingerprint === creationFingerprint) {
        return response.status(200).json({ success: true, message: 'This task was already created.', task: publicTask(existingTask) })
      }
      if (existingTask) return fail(response, 409, 'This task request key was already used for different task details.')
    }
    if (meetingActionKey && creationFingerprint && typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      const existingTask = await Task.findOne({ meetingActionKey }).select('+creationRequestFingerprint')
      if (existingTask?.creationRequestFingerprint === creationFingerprint) {
        return response.status(200).json({ success: true, message: 'This meeting action task was already created.', task: publicTask(existingTask) })
      }
      if (existingTask) return fail(response, 409, 'This meeting action was already approved with different task details.')
    }
    return fail(response, 500, 'Unable to create task.')
  }
}

export const listTasks: RequestHandler = async (request, response) => {
  try {
    const projectId = routeParam(request.params.projectId)
    if (!projectId) return fail(response, 400, 'Invalid project ID.')
    const access = await loadProjectAccess(projectId, request.auth!.userId)
    if ('error' in access) return accessFailure(response, access.error)
    const filter: Record<string, unknown> = { project: access.project._id }
    const status = request.query.status
    const priority = request.query.priority
    const assignee = request.query.assignee
    if (status !== undefined) {
      if (typeof status !== 'string' || !statuses.includes(status as TaskStatus)) return fail(response, 400, 'Invalid task status filter.')
      filter.status = status
    }
    if (priority !== undefined) {
      if (typeof priority !== 'string' || !priorities.includes(priority as TaskPriority)) return fail(response, 400, 'Invalid task priority filter.')
      filter.priority = priority
    }
    if (assignee !== undefined) {
      if (typeof assignee !== 'string' || !mongoose.isObjectIdOrHexString(assignee)) return fail(response, 400, 'Invalid assignee filter.')
      filter.assignees = new Types.ObjectId(assignee)
    }
    const tasks = await Task.find(filter).sort({ createdAt: -1 })
    return response.status(200).json({ success: true, tasks: tasks.map(publicTask) })
  } catch {
    return fail(response, 500, 'Unable to retrieve tasks.')
  }
}

type TaskAccessResult =
  | { error: 'invalid-task' | 'missing-task' | AccessError; task?: TaskDocument }
  | ({ task: TaskDocument } & Exclude<ProjectAccessResult, { error: AccessError }>)

async function loadTaskAccess(taskId: string, userId: string): Promise<TaskAccessResult> {
  if (!mongoose.isObjectIdOrHexString(taskId)) return { error: 'invalid-task' as const }
  const task = await Task.findById(taskId)
  if (!task) return { error: 'missing-task' as const }
  const access = await loadProjectAccess(task.project.toString(), userId)
  if ('error' in access) return { error: access.error, task }
  return { task, ...access }
}

function taskAccessFailure(response: Parameters<RequestHandler>[1], error: string): void {
  if (error === 'invalid-task') fail(response, 400, 'Invalid task ID.')
  else if (error === 'missing-task' || error === 'missing-project' || error === 'missing-workspace') fail(response, 404, 'Task not found.')
  else fail(response, 403, 'You do not have access to this task.')
}

export const getTask: RequestHandler = async (request, response) => {
  try {
    const taskId = routeParam(request.params.taskId)
    if (!taskId) return fail(response, 400, 'Invalid task ID.')
    const access = await loadTaskAccess(taskId, request.auth!.userId)
    if ('error' in access) return taskAccessFailure(response, access.error)
    return response.status(200).json({ success: true, task: publicTask(access.task) })
  } catch {
    return fail(response, 500, 'Unable to retrieve task.')
  }
}

export const updateTask: RequestHandler = async (request, response) => {
  try {
    const taskId = routeParam(request.params.taskId)
    if (!taskId) return fail(response, 400, 'Invalid task ID.')
    const access = await loadTaskAccess(taskId, request.auth!.userId)
    if ('error' in access) return taskAccessFailure(response, access.error)
    if (!isObject(request.body)) return fail(response, 400, 'Request body must be an object.')
    const isManager = canManageWorkspace(access.role)
    const isAssignee = access.task.assignees.some((id) => id.toString() === request.auth!.userId)
    if (!isManager && (!isAssignee || Object.keys(request.body).some((key) => key !== 'status'))) {
      return fail(response, 403, isAssignee ? 'Members may update task status only.' : 'Only assignees may update task status.')
    }
    const invalid = validateFields(request.body)
    if (invalid) return fail(response, 400, invalid)
    if (request.body.assignees && !await validateAssignees(request.body.assignees as string[], access.workspace)) {
      return fail(response, 400, 'Every assignee must be an existing member of this workspace.')
    }
    const previousStatus = access.task.status
    const previousAssignees = access.task.assignees.map((id) => id.toString())
    const previousAssigneeKey = [...previousAssignees].sort().join(',')
    applyFields(access.task, request.body)
    if (request.body.status !== undefined) {
      if (access.task.status === 'completed' && (previousStatus !== 'completed' || !access.task.completedAt)) access.task.completedAt = new Date()
      if (access.task.status !== 'completed') access.task.completedAt = undefined
    }
    await access.task.save()
    const taskPayload = { task: publicTask(access.task), taskId: access.task.id, projectId: access.project.id, workspaceId: access.workspace.id }
    publishTaskEvent('task:updated', taskPayload)
    if (previousStatus !== access.task.status) {
      publishTaskEvent('task:statusChanged', taskPayload)
      await recordActivity({
        actorId: request.auth!.userId,
        recipientIds: [...access.task.assignees.map((id) => id.toString()), access.task.createdBy.toString()],
        workspaceId: access.workspace.id,
        projectId: access.project.id,
        taskId: access.task.id,
        type: 'task-status-changed',
        message: `Changed the status of “${access.task.title}” to ${access.task.status.replace('-', ' ')}.`,
        sourceId: `${access.task.id}:${access.task.updatedAt.toISOString()}`,
      })
    }
    const currentAssignees = access.task.assignees.map((id) => id.toString())
    if (previousAssigneeKey !== [...currentAssignees].sort().join(',')) {
      publishTaskEvent('task:assigned', taskPayload)
      await recordActivity({
        actorId: request.auth!.userId,
        recipientIds: currentAssignees.filter((id) => !previousAssignees.includes(id)),
        workspaceId: access.workspace.id,
        projectId: access.project.id,
        taskId: access.task.id,
        type: 'task-assigned',
        message: `Assigned you to “${access.task.title}”.`,
        sourceId: `${access.task.id}:${access.task.updatedAt.toISOString()}`,
      })
    }
    const generalFieldsChanged = Object.keys(request.body).some((key) => key !== 'status' && key !== 'assignees')
    if (generalFieldsChanged) await recordActivity({
      actorId: request.auth!.userId,
      recipientIds: [...access.task.assignees.map((id) => id.toString()), access.task.createdBy.toString()],
      workspaceId: access.workspace.id,
      projectId: access.project.id,
      taskId: access.task.id,
      type: 'task-updated',
      message: `Updated task “${access.task.title}”.`,
      sourceId: `${access.task.id}:${access.task.updatedAt.toISOString()}`,
    })
    return response.status(200).json({ success: true, task: publicTask(access.task) })
  } catch (error) {
    if (validationError(error)) return fail(response, 400, 'Task data is invalid.')
    return fail(response, 500, 'Unable to update task.')
  }
}

export const deleteTask: RequestHandler = async (request, response) => {
  try {
    const taskId = routeParam(request.params.taskId)
    if (!taskId) return fail(response, 400, 'Invalid task ID.')
    const access = await loadTaskAccess(taskId, request.auth!.userId)
    if ('error' in access) return taskAccessFailure(response, access.error)
    if (!canManageWorkspace(access.role)) return fail(response, 403, 'Only workspace owners and admins can delete tasks.')
    await access.task.deleteOne()
    publishTaskDeleted({ taskId: access.task.id, projectId: access.project.id, workspaceId: access.workspace.id })
    return response.status(200).json({ success: true, message: 'Task deleted successfully.' })
  } catch {
    return fail(response, 500, 'Unable to delete task.')
  }
}
