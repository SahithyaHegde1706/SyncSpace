import type { RequestHandler } from 'express'
import mongoose, { Types } from 'mongoose'
import { AIServiceError, sendAIError, sendAIHttpError } from '../ai/aiErrors.js'
import MeetingNote, { type MeetingNoteActionItem, type MeetingNoteDecision, type MeetingNoteDocument, type MeetingNoteFields, type MeetingNotePoint } from '../models/MeetingNote.js'
import Message from '../models/Message.js'
import Project from '../models/Project.js'
import Task from '../models/Task.js'
import User from '../models/User.js'
import type { WorkspaceDocument, WorkspaceMemberRole } from '../models/Workspace.js'
import { generateMeetingNotes as buildGeneratedMeetingNotes } from '../services/meetingNotes.js'
import { canManageWorkspace, getWorkspaceAccess } from '../services/workspaceAccess.js'

const uuidPattern = /^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i
const priorities = ['low', 'medium', 'high', 'urgent'] as const
const activeGenerations = new Set<string>()
type Response = Parameters<RequestHandler>[1]

function fail(response: Response, status: number, message: string) { sendAIHttpError(response, status, message) }
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function idParam(value: string | string[] | undefined): string | null { return typeof value === 'string' && mongoose.isObjectIdOrHexString(value) ? value : null }
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

async function workspaceAccess(workspaceId: string, userId: string, response: Response): Promise<{ workspace: WorkspaceDocument; role: WorkspaceMemberRole } | null> {
  const access = await getWorkspaceAccess(workspaceId, userId)
  if (!access.workspace) { fail(response, 404, 'Workspace was not found.'); return null }
  if (!access.role) { fail(response, 403, 'You do not have access to this workspace.'); return null }
  return { workspace: access.workspace, role: access.role }
}

async function projectInWorkspace(workspaceId: string, projectId: unknown, response: Response) {
  if (typeof projectId !== 'string' || !mongoose.isObjectIdOrHexString(projectId)) { fail(response, 400, 'Project ID is invalid.'); return null }
  const project = await Project.findOne({ _id: projectId, workspace: workspaceId })
  if (!project) { fail(response, 404, 'Project was not found in this workspace.'); return null }
  return project
}

function notePublic(note: MeetingNoteDocument) {
  const id = (value: unknown) => value ? String(value) : null
  const point = (value: MeetingNotePoint) => ({ id: value.id, text: value.text, evidence: value.evidence ?? '', sourceMessageIds: value.sourceMessageIds.map(String) })
  return {
    id: note._id.toString(), workspaceId: note.workspace.toString(), projectId: note.project ? note.project.toString() : null, source: note.source,
    createdBy: note.createdBy.toString(), title: note.title, meetingDate: note.meetingDate ? note.meetingDate.toISOString().slice(0, 10) : null,
    overview: note.overview, discussionPoints: (note.discussionPoints ?? []).map(point),
    decisions: (note.decisions ?? []).map((item) => ({ ...point(item), kind: item.kind })),
    actionItems: (note.actionItems ?? []).map((item) => ({
      id: item.id, title: item.title, description: item.description ?? '', evidence: item.evidence ?? '',
      sourceMessageIds: item.sourceMessageIds.map(String), assigneeId: id(item.assignee ?? null), assigneeName: item.assigneeName ?? null,
      dueDate: item.dueDate ? item.dueDate.toISOString().slice(0, 10) : null,
      priority: item.priority ?? null, taskId: id(item.task ?? null),
    })),
    unresolvedQuestions: (note.unresolvedQuestions ?? []).map(point), followUpTopics: (note.followUpTopics ?? []).map(point),
    sourceMessageIds: note.sourceMessageIds.map(String), createdAt: note.createdAt, updatedAt: note.updatedAt,
  }
}

async function noteAccess(workspaceId: string, noteId: string, userId: string, response: Response, editable = false) {
  const access = await getWorkspaceAccess(workspaceId, userId)
  if (!access.workspace) { fail(response, 404, 'Workspace was not found.'); return null }
  if (!access.role) { fail(response, 403, 'You do not have access to this workspace.'); return null }
  const note = await MeetingNote.findOne({ _id: noteId, workspace: workspaceId })
  if (!note) { fail(response, 404, 'Meeting note was not found.'); return null }
  if (editable && note.createdBy.toString() !== userId && !canManageWorkspace(access.role)) {
    fail(response, 403, 'Only the note creator or a workspace owner or admin can edit this meeting note.')
    return null
  }
  return { note, workspace: access.workspace, role: access.role }
}

function onlyKeys(value: Record<string, unknown>, allowed: string[]) { return Object.keys(value).every((key) => allowed.includes(key)) }
function validString(value: unknown, maxLength: number, allowEmpty = false): value is string {
  return typeof value === 'string' && value.trim().length <= maxLength && (allowEmpty || Boolean(value.trim()))
}

async function validateSourceIds(ids: unknown, workspaceId: string, projectId: string | null, response: Response): Promise<Types.ObjectId[] | null> {
  if (!Array.isArray(ids) || ids.length > 200 || ids.some((id) => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id))) {
    fail(response, 400, 'Source message references are invalid.')
    return null
  }
  const unique = [...new Set(ids as string[])]
  if (unique.length !== ids.length) { fail(response, 400, 'Source message references must be unique.'); return null }
  if (!unique.length) { fail(response, 400, 'At least one source message is required.'); return null }
  const projectFilter = projectId ? { project: projectId } : { project: { $exists: false } }
  const found = await Message.find({ _id: { $in: unique }, workspace: workspaceId, ...projectFilter, deletedAt: null }).select('_id').lean()
  if (found.length !== unique.length) { fail(response, 400, 'Every source must be an available message in the selected conversation.'); return null }
  return unique.map((id) => new Types.ObjectId(id))
}

function readPointArray(value: unknown, topLevelIds: Set<string>, response: Response): MeetingNotePoint[] | null {
  if (!Array.isArray(value) || value.length > 16) { fail(response, 400, 'Note sections may contain at most 16 entries.'); return null }
  const items: MeetingNotePoint[] = []
  for (const raw of value) {
    if (!isRecord(raw) || !onlyKeys(raw, ['id', 'text', 'evidence', 'sourceMessageIds']) || typeof raw.id !== 'string' || !uuidPattern.test(raw.id)
      || !validString(raw.text, 500) || !validString(raw.evidence, 300, true) || !Array.isArray(raw.sourceMessageIds) || raw.sourceMessageIds.length > 5
      || raw.sourceMessageIds.some((id) => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id) || !topLevelIds.has(id))) {
      fail(response, 400, 'A meeting note section contains invalid content or source references.')
      return null
    }
    items.push({ id: raw.id, text: raw.text.trim(), evidence: raw.evidence.trim(), sourceMessageIds: raw.sourceMessageIds.map((id) => new Types.ObjectId(id as string)) })
  }
  if (new Set(items.map((item) => item.id)).size !== items.length) { fail(response, 400, 'Meeting note section IDs must be unique.'); return null }
  return items
}

export const generateMeetingNotes: RequestHandler = async (request, response) => {
  const workspaceId = idParam(request.params.workspaceId)
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  if (!isRecord(request.body) || !onlyKeys(request.body, ['source', 'projectId', 'title', 'meetingDate'])) return fail(response, 400, 'Meeting note generation input is invalid.')
  const { source, projectId: suppliedProjectId, title, meetingDate: rawDate } = request.body
  if (source !== 'workspace' && source !== 'project') return fail(response, 400, 'Choose a workspace or project conversation.')
  if (source === 'workspace' && suppliedProjectId !== undefined) return fail(response, 400, 'Workspace conversation generation cannot include a project ID.')
  if (source === 'project' && (typeof suppliedProjectId !== 'string' || !mongoose.isObjectIdOrHexString(suppliedProjectId))) return fail(response, 400, 'Project ID is invalid.')
  if (title !== undefined && !validString(title, 120)) return fail(response, 400, 'Meeting title must be 1 to 120 characters.')
  if (rawDate !== undefined && rawDate !== null && !isCalendarDate(rawDate)) return fail(response, 400, 'Meeting date must be a valid calendar date.')
  try {
    const access = await workspaceAccess(workspaceId, userId, response)
    if (!access) return
    if (source === 'project' && !await projectInWorkspace(workspaceId, suppliedProjectId, response)) return
    const key = `${workspaceId}:${userId}:${source}:${source === 'project' ? suppliedProjectId : 'workspace'}`
    if (activeGenerations.has(key)) return fail(response, 409, 'Meeting notes are already being generated for this conversation.')
    activeGenerations.add(key)
    try {
      const result = await buildGeneratedMeetingNotes({
        workspaceId, userId, workspace: access.workspace, source,
        ...(source === 'project' ? { projectId: suppliedProjectId as string } : {}),
        ...(typeof title === 'string' ? { title: title.trim() } : {}),
        meetingDate: isCalendarDate(rawDate) ? new Date(`${rawDate}T00:00:00.000Z`) : null,
      })
      return response.status(200).json({ success: true, ...result })
    } finally { activeGenerations.delete(key) }
  } catch (error) {
    if (error instanceof AIServiceError) return sendAIError(response, error)
    return fail(response, 500, 'Meeting notes could not be generated. Please try again.')
  }
}

export const listMeetingNotes: RequestHandler = async (request, response) => {
  const workspaceId = idParam(request.params.workspaceId)
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  try {
    if (!await workspaceAccess(workspaceId, userId, response)) return
    const filter: Record<string, unknown> = { workspace: workspaceId }
    if (request.query.projectId !== undefined) {
      if (typeof request.query.projectId !== 'string' || !mongoose.isObjectIdOrHexString(request.query.projectId)) return fail(response, 400, 'Project ID is invalid.')
      if (!await projectInWorkspace(workspaceId, request.query.projectId, response)) return
      filter.project = request.query.projectId
    }
    if (request.query.source !== undefined) {
      if (request.query.source !== 'workspace' && request.query.source !== 'project') return fail(response, 400, 'Meeting note source is invalid.')
      filter.source = request.query.source
    }
    const notes = await MeetingNote.find(filter).sort({ updatedAt: -1, _id: -1 }).limit(50).lean()
    return response.status(200).json({ success: true, notes: notes.map((note) => notePublic(MeetingNote.hydrate(note as unknown as MeetingNoteFields))) })
  } catch { return fail(response, 500, 'Meeting notes could not be loaded. Please try again.') }
}

export const getMeetingNote: RequestHandler = async (request, response) => {
  const workspaceId = idParam(request.params.workspaceId)
  const noteId = idParam(request.params.noteId)
  if (!workspaceId || !noteId) return fail(response, 400, 'Workspace or meeting note ID is invalid.')
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  try {
    if (!await workspaceAccess(workspaceId, userId, response)) return
    const note = await MeetingNote.findOne({ _id: noteId, workspace: workspaceId })
    if (!note) return fail(response, 404, 'Meeting note was not found.')
    return response.status(200).json({ success: true, note: notePublic(note) })
  } catch { return fail(response, 500, 'Meeting note could not be loaded. Please try again.') }
}

interface ParsedCreateBody { body: Record<string, unknown>; source: 'workspace' | 'project'; projectId: string | null; title: string; overview: string; meetingDate: string | null }
function parseCreateBody(body: unknown, response: Response): ParsedCreateBody | null {
  const keys = ['source', 'projectId', 'title', 'meetingDate', 'overview', 'discussionPoints', 'decisions', 'actionItems', 'unresolvedQuestions', 'followUpTopics', 'sourceMessageIds']
  if (!isRecord(body) || !onlyKeys(body, keys)) { fail(response, 400, 'Meeting note data is invalid.'); return null }
  if (body.source !== 'workspace' && body.source !== 'project') { fail(response, 400, 'Meeting note source is invalid.'); return null }
  if (body.source === 'workspace' && body.projectId !== null) { fail(response, 400, 'Workspace notes cannot have a project ID.'); return null }
  if (body.source === 'project' && (typeof body.projectId !== 'string' || !mongoose.isObjectIdOrHexString(body.projectId))) { fail(response, 400, 'Project ID is invalid.'); return null }
  if (!validString(body.title, 120) || !validString(body.overview, 2_000) || (body.meetingDate !== null && !isCalendarDate(body.meetingDate))) { fail(response, 400, 'Meeting title, date, or overview is invalid.'); return null }
  return { body, source: body.source as 'workspace' | 'project', projectId: typeof body.projectId === 'string' ? body.projectId : null, title: body.title, overview: body.overview, meetingDate: isCalendarDate(body.meetingDate) ? body.meetingDate : null }
}

export const createMeetingNote: RequestHandler = async (request, response) => {
  const workspaceId = idParam(request.params.workspaceId)
  if (!workspaceId) return fail(response, 400, 'Workspace ID is invalid.')
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  try {
    const access = await workspaceAccess(workspaceId, userId, response)
    if (!access) return
    const parsed = parseCreateBody(request.body, response)
    if (!parsed) return
    if (parsed.projectId && !await projectInWorkspace(workspaceId, parsed.projectId, response)) return
    const sources = await validateSourceIds(parsed.body.sourceMessageIds, workspaceId, parsed.projectId, response)
    if (!sources) return
    const sourceIds = new Set(sources.map(String))
    const discussionPoints = readPointArray(parsed.body.discussionPoints, sourceIds, response)
    if (!discussionPoints) return
    const unresolvedQuestions = readPointArray(parsed.body.unresolvedQuestions, sourceIds, response)
    if (!unresolvedQuestions) return
    const followUpTopics = readPointArray(parsed.body.followUpTopics, sourceIds, response)
    if (!followUpTopics) return
    const rawDecisions = parsed.body.decisions
    if (!Array.isArray(rawDecisions) || rawDecisions.length > 16) return fail(response, 400, 'Decisions must contain at most 16 entries.')
    const decisions: MeetingNoteDecision[] = []
    for (const item of rawDecisions) {
      if (!isRecord(item) || !['confirmed', 'proposed'].includes(String(item.kind))) return fail(response, 400, 'A decision entry is invalid.')
      const [point] = readPointArray([{ id: item.id, text: item.text, evidence: item.evidence, sourceMessageIds: item.sourceMessageIds }], sourceIds, response) ?? []
      if (!point) return
      decisions.push({ ...point, kind: item.kind as MeetingNoteDecision['kind'] })
    }
    const rawActions = parsed.body.actionItems
    if (!Array.isArray(rawActions) || rawActions.length > 16) return fail(response, 400, 'Action items must contain at most 16 entries.')
    const validMemberIds = new Set(access.workspace.members.map((member) => member.user.toString()))
    const actionItems: MeetingNoteActionItem[] = []
    for (const item of rawActions) {
      if (!isRecord(item) || !onlyKeys(item, ['id', 'title', 'description', 'evidence', 'sourceMessageIds', 'assigneeId', 'assigneeName', 'dueDate', 'priority', 'taskId'])
        || typeof item.id !== 'string' || !uuidPattern.test(item.id) || !validString(item.title, 150) || !validString(item.description, 1_000, true)
        || !validString(item.evidence, 300, true) || !Array.isArray(item.sourceMessageIds) || item.sourceMessageIds.length < 1 || item.sourceMessageIds.length > 5
        || item.sourceMessageIds.some((id) => typeof id !== 'string' || !sourceIds.has(id))
        || (item.assigneeId !== null && (typeof item.assigneeId !== 'string' || !mongoose.isObjectIdOrHexString(item.assigneeId) || !validMemberIds.has(item.assigneeId)))
        || (item.dueDate !== null && !isCalendarDate(item.dueDate)) || (item.priority !== null && !priorities.includes(item.priority as typeof priorities[number]))
        || (item.taskId !== null && item.taskId !== undefined)) return fail(response, 400, 'An action item is invalid.')
      const assignee = typeof item.assigneeId === 'string' ? await User.findById(item.assigneeId).select('name') : null
      if (item.assigneeId && !assignee) return fail(response, 400, 'Action item assignees must be workspace members.')
      actionItems.push({ id: item.id, title: item.title.trim(), description: item.description.trim(), evidence: item.evidence.trim(), sourceMessageIds: item.sourceMessageIds.map((id) => new Types.ObjectId(id as string)), assignee: item.assigneeId ? new Types.ObjectId(item.assigneeId) : null, assigneeName: assignee?.name ?? null, dueDate: isCalendarDate(item.dueDate) ? new Date(`${item.dueDate}T00:00:00.000Z`) : null, priority: item.priority as MeetingNoteActionItem['priority'], task: null })
    }
    if (new Set(actionItems.map((item) => item.id)).size !== actionItems.length) return fail(response, 400, 'Action item IDs must be unique.')
    const note = await MeetingNote.create({
      workspace: new Types.ObjectId(workspaceId), project: parsed.projectId ? new Types.ObjectId(parsed.projectId) : null,
      source: parsed.source, createdBy: new Types.ObjectId(userId), title: parsed.title.trim(),
      meetingDate: isCalendarDate(parsed.body.meetingDate) ? new Date(`${parsed.body.meetingDate}T00:00:00.000Z`) : null,
      overview: parsed.overview.trim(), discussionPoints, decisions, actionItems, unresolvedQuestions, followUpTopics, sourceMessageIds: sources,
    })
    return response.status(201).json({ success: true, note: notePublic(note) })
  } catch { return fail(response, 500, 'Meeting note could not be saved. Please try again.') }
}

function preservePointArray(input: unknown, previous: MeetingNotePoint[], response: Response, decisions = false): MeetingNotePoint[] | MeetingNoteDecision[] | null {
  const allowed = decisions ? ['id', 'text'] : ['id', 'text']
  if (!Array.isArray(input) || input.length > 16) { fail(response, 400, 'Meeting note section may contain at most 16 entries.'); return null }
  const values: Array<MeetingNotePoint | MeetingNoteDecision> = []
  for (const row of input) {
    if (!isRecord(row) || !onlyKeys(row, allowed) || typeof row.id !== 'string' || !uuidPattern.test(row.id) || !validString(row.text, 500)) { fail(response, 400, 'Meeting note section contains invalid content.'); return null }
    const old = previous.find((point) => point.id === row.id)
    const base = old ?? { id: row.id, evidence: '', sourceMessageIds: [] }
    values.push({ ...base, text: row.text.trim(), ...(decisions ? { kind: (old as MeetingNoteDecision | undefined)?.kind ?? 'proposed' } : {}) } as MeetingNotePoint | MeetingNoteDecision)
  }
  if (new Set(values.map((point) => point.id)).size !== values.length) { fail(response, 400, 'Meeting note section IDs must be unique.'); return null }
  return values
}

export const updateMeetingNote: RequestHandler = async (request, response) => {
  const workspaceId = idParam(request.params.workspaceId)
  const noteId = idParam(request.params.noteId)
  if (!workspaceId || !noteId) return fail(response, 400, 'Workspace or meeting note ID is invalid.')
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  if (!isRecord(request.body)) return fail(response, 400, 'Meeting note changes must be an object.')
  const allowed = ['title', 'meetingDate', 'overview', 'discussionPoints', 'decisions', 'actionItems', 'unresolvedQuestions', 'followUpTopics']
  if (!onlyKeys(request.body, allowed) || Object.keys(request.body).length === 0) return fail(response, 400, 'Only editable meeting note fields can be changed.')
  try {
    const authorized = await noteAccess(workspaceId, noteId, userId, response, true)
    if (!authorized) return
    const { note, workspace } = authorized
    if ('title' in request.body) { if (!validString(request.body.title, 120)) return fail(response, 400, 'Meeting title must be 1 to 120 characters.'); note.title = request.body.title.trim() }
    if ('meetingDate' in request.body) { if (request.body.meetingDate !== null && !isCalendarDate(request.body.meetingDate)) return fail(response, 400, 'Meeting date is invalid.'); note.meetingDate = isCalendarDate(request.body.meetingDate) ? new Date(`${request.body.meetingDate}T00:00:00.000Z`) : null }
    if ('overview' in request.body) { if (!validString(request.body.overview, 2_000)) return fail(response, 400, 'Meeting overview is invalid.'); note.overview = request.body.overview.trim() }
    const sections: Array<[keyof typeof request.body, keyof typeof note, boolean]> = [
      ['discussionPoints', 'discussionPoints', false], ['decisions', 'decisions', true], ['unresolvedQuestions', 'unresolvedQuestions', false], ['followUpTopics', 'followUpTopics', false],
    ]
    for (const [key, noteKey, decisions] of sections) if (key in request.body) {
      const updated = preservePointArray(request.body[key], note[noteKey] as MeetingNotePoint[], response, decisions)
      if (!updated) return
      if (noteKey === 'discussionPoints') note.discussionPoints = updated as MeetingNotePoint[]
      else if (noteKey === 'decisions') note.decisions = updated as MeetingNoteDecision[]
      else if (noteKey === 'unresolvedQuestions') note.unresolvedQuestions = updated as MeetingNotePoint[]
      else if (noteKey === 'followUpTopics') note.followUpTopics = updated as MeetingNotePoint[]
    }
    if ('actionItems' in request.body) {
      const rows = request.body.actionItems
      if (!Array.isArray(rows) || rows.length > 16) return fail(response, 400, 'Action items may contain at most 16 entries.')
      const members = new Set(workspace.members.map((member) => member.user.toString()))
      const updated: MeetingNoteActionItem[] = []
      for (const row of rows) {
        if (!isRecord(row) || !onlyKeys(row, ['id', 'title', 'description', 'assigneeId', 'dueDate', 'priority']) || typeof row.id !== 'string' || !uuidPattern.test(row.id)
          || !validString(row.title, 150) || !validString(row.description, 1_000, true)
          || (row.assigneeId !== null && (typeof row.assigneeId !== 'string' || !mongoose.isObjectIdOrHexString(row.assigneeId) || !members.has(row.assigneeId)))
          || (row.dueDate !== null && !isCalendarDate(row.dueDate)) || (row.priority !== null && !priorities.includes(row.priority as typeof priorities[number]))) return fail(response, 400, 'An action item contains invalid content.')
        const previous = note.actionItems.find((item) => item.id === row.id)
        if (!previous) return fail(response, 400, 'New action items must be generated from conversation sources before editing.')
        if (previous.task && (row.title !== previous.title || row.description !== previous.description || row.assigneeId !== (previous.assignee?.toString() ?? null) || row.dueDate !== (previous.dueDate?.toISOString().slice(0, 10) ?? null) || row.priority !== (previous.priority ?? null))) return fail(response, 409, 'An action item linked to a task cannot be changed.')
        const assignee = typeof row.assigneeId === 'string' ? await User.findById(row.assigneeId).select('name') : null
        if (row.assigneeId && !assignee) return fail(response, 400, 'Action item assignees must be workspace members.')
        updated.push({ ...previous, title: row.title.trim(), description: row.description.trim(), assignee: row.assigneeId ? new Types.ObjectId(row.assigneeId) : null, assigneeName: assignee?.name ?? null, dueDate: isCalendarDate(row.dueDate) ? new Date(`${row.dueDate}T00:00:00.000Z`) : null, priority: row.priority as MeetingNoteActionItem['priority'] })
      }
      if (new Set(updated.map((item) => item.id)).size !== updated.length) return fail(response, 400, 'Action item IDs must be unique.')
      note.actionItems = updated as typeof note.actionItems
    }
    await note.save()
    return response.status(200).json({ success: true, note: notePublic(note) })
  } catch { return fail(response, 500, 'Meeting note could not be updated. Please try again.') }
}

export const deleteMeetingNote: RequestHandler = async (request, response) => {
  const workspaceId = idParam(request.params.workspaceId)
  const noteId = idParam(request.params.noteId)
  if (!workspaceId || !noteId) return fail(response, 400, 'Workspace or meeting note ID is invalid.')
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  try {
    const authorized = await noteAccess(workspaceId, noteId, userId, response, true)
    if (!authorized) return
    await authorized.note.deleteOne()
    return response.status(200).json({ success: true, message: 'Meeting note deleted.' })
  } catch { return fail(response, 500, 'Meeting note could not be deleted. Please try again.') }
}

export const linkMeetingNoteTask: RequestHandler = async (request, response) => {
  const workspaceId = idParam(request.params.workspaceId)
  const noteId = idParam(request.params.noteId)
  const actionItemId = request.params.actionItemId
  if (!workspaceId || !noteId || typeof actionItemId !== 'string' || !uuidPattern.test(actionItemId)) return fail(response, 400, 'Workspace, note, or action item ID is invalid.')
  const userId = request.auth?.userId
  if (!userId) return fail(response, 401, 'Authentication is required.')
  if (!isRecord(request.body) || !onlyKeys(request.body, ['taskId']) || typeof request.body.taskId !== 'string' || !mongoose.isObjectIdOrHexString(request.body.taskId)) return fail(response, 400, 'Task ID is invalid.')
  try {
    const authorized = await noteAccess(workspaceId, noteId, userId, response, true)
    if (!authorized) return
    const item = authorized.note.actionItems.find((action) => action.id === actionItemId)
    if (!item) return fail(response, 404, 'Meeting action item was not found.')
    const task = await Task.findById(request.body.taskId).select('+meetingActionKey')
    const expectedActionKey = `${authorized.note.id}_${item.id}`.toLowerCase()
    if (!task || task.meetingActionKey !== expectedActionKey) return fail(response, 404, 'Task was not created for this meeting action.')
    const project = await Project.findOne({ _id: task.project, workspace: workspaceId })
    if (!project || (authorized.note.project && authorized.note.project.toString() !== project.id)) return fail(response, 400, 'Task must belong to the selected workspace or project.')
    if (item.task && item.task.toString() !== task.id) return fail(response, 409, 'A different task is already linked to this action item.')
    item.task = task._id
    await authorized.note.save()
    return response.status(200).json({ success: true, note: notePublic(authorized.note) })
  } catch { return fail(response, 500, 'The task could not be linked to this action item.') }
}
