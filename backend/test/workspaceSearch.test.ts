import assert from 'node:assert/strict'
import test from 'node:test'
import { Types } from 'mongoose'
import MeetingNote from '../src/models/MeetingNote.js'
import Message from '../src/models/Message.js'
import Project from '../src/models/Project.js'
import ProjectAIReport from '../src/models/ProjectAIReport.js'
import Task from '../src/models/Task.js'
import Workspace from '../src/models/Workspace.js'
import { searchWorkspace, workspaceSearchTypes } from '../src/services/workspaceSearch.js'

const userId = '507f1f77bcf86cd799439011'
const workspaceId = '507f1f77bcf86cd799439012'
const projectId = new Types.ObjectId('507f1f77bcf86cd799439013')
const now = new Date('2026-01-02T00:00:00.000Z')

function query<T>(items: T[]) {
  return {
    select() { return this },
    sort() { return this },
    limit() { return this },
    lean: async () => items,
  }
}

test('workspace keyword search covers every retained result category', async () => {
  const originals = {
    workspace: Workspace.findById,
    project: Project.find,
    message: Message.find,
    task: Task.find,
    note: MeetingNote.find,
    report: ProjectAIReport.find,
  }
  Workspace.findById = (() => Promise.resolve({ members: [{ user: new Types.ObjectId(userId), role: 'member' }] })) as unknown as typeof Workspace.findById
  let projectLookups = 0
  Project.find = (() => {
    projectLookups += 1
    return query(projectLookups === 1
      ? [{ _id: projectId, name: 'Launch rollout' }]
      : [{ _id: projectId, name: 'Launch rollout', description: 'Plan launch rollout', status: 'active', priority: 'high', updatedAt: now }])
  }) as unknown as typeof Project.find
  Message.find = (() => query([{ _id: new Types.ObjectId(), project: null, content: 'Discuss launch rollout', createdAt: now }])) as unknown as typeof Message.find
  Task.find = (() => query([{ _id: new Types.ObjectId(), project: projectId, title: 'Launch rollout checklist', description: 'Prepare the launch rollout', status: 'todo', priority: 'high', dueDate: null, updatedAt: now }])) as unknown as typeof Task.find
  MeetingNote.find = (() => query([{ _id: new Types.ObjectId(), project: null, title: 'Launch rollout meeting', overview: 'Review launch rollout', discussionPoints: [], decisions: [], actionItems: [], meetingDate: now, updatedAt: now }])) as unknown as typeof MeetingNote.find
  ProjectAIReport.find = (() => query([{ _id: new Types.ObjectId(), project: projectId, report: { overview: 'Launch rollout is on track' }, generatedAt: now }])) as unknown as typeof ProjectAIReport.find

  try {
    assert.deepEqual(workspaceSearchTypes, ['conversations', 'projects', 'tasks', 'meeting-notes', 'project-reports'])
    const response = await searchWorkspace({ workspaceId, userId, query: 'launch rollout' })
    assert.deepEqual(new Set(response.results.map((result) => result.type)), new Set(workspaceSearchTypes))
    assert.ok(response.results.every((result) => result.matchType === 'keyword'))
  } finally {
    Workspace.findById = originals.workspace
    Project.find = originals.project
    Message.find = originals.message
    Task.find = originals.task
    MeetingNote.find = originals.note
    ProjectAIReport.find = originals.report
  }
})
