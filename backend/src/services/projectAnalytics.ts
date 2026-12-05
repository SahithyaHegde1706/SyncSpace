import { Types, type PipelineStage } from 'mongoose'
import Task from '../models/Task.js'
import type { ProjectDocument } from '../models/Project.js'

export interface ProjectTaskSnapshot {
  id: string
  title: string
  status: string
  priority: string
  dueDate: Date | null
  completedAt: Date | null
  updatedAt: Date
  assignees: string[]
}

export interface ProjectMetrics {
  totalTasks: number
  completedTasks: number
  pendingTasks: number
  inProgressTasks: number
  overdueTasks: number
  completionPercentage: number
  statusDistribution: Record<string, number>
  priorityDistribution: Record<string, number>
  assignedTasks: number
  unassignedTasks: number
  assigneeDistribution: Array<{ assignee: string; taskCount: number }>
  upcomingDeadlines: ProjectTaskSnapshot[]
  recentlyCompleted: ProjectTaskSnapshot[]
  tasksWithoutAssignees: ProjectTaskSnapshot[]
  missingDeadlineTasks: ProjectTaskSnapshot[]
  overdueDeadlineTasks: ProjectTaskSnapshot[]
  missingDeadlines: number
  overdueDeadlines: number
}

export interface ProjectAnalyticsSnapshot {
  project: { id: string; name: string; description: string; status: string; priority: string; createdAt: Date; updatedAt: Date; dueDate: Date | null }
  snapshotAt: Date
  metrics: ProjectMetrics
  tasks: ProjectTaskSnapshot[]
}

const detailLimit = 120
const upcomingWindowMs = 14 * 24 * 60 * 60 * 1000

export function calculateCompletionPercentage(completedTasks: number, totalTasks: number): number {
  if (!Number.isFinite(completedTasks) || !Number.isFinite(totalTasks) || totalTasks <= 0) return 0
  return Math.round(Math.min(Math.max(completedTasks, 0), totalTasks) / totalTasks * 100)
}

export function isTaskOverdue(status: string, dueDate: Date | null | undefined, snapshotAt: Date): boolean {
  return status !== 'completed' && dueDate instanceof Date && dueDate < snapshotAt
}

export async function buildProjectAnalytics(project: ProjectDocument, now = new Date()): Promise<ProjectAnalyticsSnapshot> {
  const pipeline: PipelineStage[] = [
    { $match: { project: new Types.ObjectId(project._id.toString()) } },
    { $facet: {
      groups: [
        { $group: { _id: null, total: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }, inProgress: { $sum: { $cond: [{ $eq: ['$status', 'in-progress'] }, 1, 0] } }, overdue: { $sum: { $cond: [{ $and: [{ $ne: ['$status', 'completed'] }, { $lt: ['$dueDate', now] }, { $ne: ['$dueDate', null] }] }, 1, 0] } }, missingDue: { $sum: { $cond: [{ $eq: ['$dueDate', null] }, 1, 0] } }, unassigned: { $sum: { $cond: [{ $eq: [{ $size: { $ifNull: ['$assignees', []] } }, 0] }, 1, 0] } }, assigned: { $sum: { $cond: [{ $gt: [{ $size: { $ifNull: ['$assignees', []] } }, 0] }, 1, 0] } } } },
      ],
      statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      priorities: [{ $group: { _id: '$priority', count: { $sum: 1 } } }],
      assignees: [{ $unwind: '$assignees' }, { $group: { _id: '$assignees', taskCount: { $sum: 1 } } }, { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } }, { $project: { _id: 0, assignee: { $ifNull: [{ $arrayElemAt: ['$user.name', 0] }, 'Former member'] }, taskCount: 1 } }, { $sort: { taskCount: -1, assignee: 1 } }, { $limit: 100 }],
      details: [{ $sort: { updatedAt: -1, _id: -1 } }, { $limit: detailLimit }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: 1 } }, { $lookup: { from: 'users', localField: 'assignees', foreignField: '_id', as: 'assigneeUsers' } }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: { $map: { input: '$assigneeUsers', as: 'user', in: '$$user.name' } } } }],
      upcoming: [{ $match: { status: { $ne: 'completed' }, dueDate: { $gte: now, $lte: new Date(now.getTime() + upcomingWindowMs) } } }, { $sort: { dueDate: 1 } }, { $limit: 12 }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: 1 } }, { $lookup: { from: 'users', localField: 'assignees', foreignField: '_id', as: 'assigneeUsers' } }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: { $map: { input: '$assigneeUsers', as: 'user', in: '$$user.name' } } } }],
      recentlyCompleted: [{ $match: { status: 'completed' } }, { $sort: { completedAt: -1, updatedAt: -1 } }, { $limit: 8 }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: 1 } }, { $lookup: { from: 'users', localField: 'assignees', foreignField: '_id', as: 'assigneeUsers' } }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: { $map: { input: '$assigneeUsers', as: 'user', in: '$$user.name' } } } }],
      unassignedTasks: [{ $match: { $expr: { $eq: [{ $size: { $ifNull: ['$assignees', []] } }, 0] } } }, { $sort: { updatedAt: -1 } }, { $limit: 12 }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1 } }],
      missingDeadlineTasks: [{ $match: { dueDate: null } }, { $sort: { updatedAt: -1 } }, { $limit: 12 }, { $project: { title: 1, status: 1, priority: 1, completedAt: 1, updatedAt: 1, assignees: 1 } }, { $lookup: { from: 'users', localField: 'assignees', foreignField: '_id', as: 'assigneeUsers' } }, { $project: { title: 1, status: 1, priority: 1, completedAt: 1, updatedAt: 1, assignees: { $map: { input: '$assigneeUsers', as: 'user', in: '$$user.name' } } } }],
      overdueDeadlineTasks: [{ $match: { status: { $ne: 'completed' }, dueDate: { $lt: now } } }, { $sort: { dueDate: 1 } }, { $limit: 12 }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: 1 } }, { $lookup: { from: 'users', localField: 'assignees', foreignField: '_id', as: 'assigneeUsers' } }, { $project: { title: 1, status: 1, priority: 1, dueDate: 1, completedAt: 1, updatedAt: 1, assignees: { $map: { input: '$assigneeUsers', as: 'user', in: '$$user.name' } } } }],
    } },
  ]
  const [facet] = await Task.aggregate(pipeline)
  const groups = facet?.groups?.[0] ?? { total: 0, completed: 0, inProgress: 0, overdue: 0, missingDue: 0, unassigned: 0, assigned: 0 }
  const details: ProjectTaskSnapshot[] = (facet?.details ?? []).map((task: Record<string, unknown> & { _id: Types.ObjectId }) => ({
    id: task._id.toString(), title: String(task.title ?? ''), status: String(task.status ?? ''), priority: String(task.priority ?? ''),
    dueDate: task.dueDate instanceof Date ? task.dueDate : null, completedAt: task.completedAt instanceof Date ? task.completedAt : null,
    updatedAt: task.updatedAt instanceof Date ? task.updatedAt : now, assignees: Array.isArray(task.assignees) ? task.assignees.map(String) : [],
  }))
  const statusDistribution = Object.fromEntries((facet?.statuses ?? []).map((row: { _id: string; count: number }) => [row._id, row.count]))
  const priorityDistribution = Object.fromEntries((facet?.priorities ?? []).map((row: { _id: string; count: number }) => [row._id, row.count]))
  const totalTasks = Number(groups.total ?? 0)
  const completedTasks = Number(groups.completed ?? 0)
  const relatedDetails = (rows: Array<Record<string, unknown> & { _id: Types.ObjectId }>): ProjectTaskSnapshot[] => rows.map((task) => ({
    id: task._id.toString(), title: String(task.title ?? ''), status: String(task.status ?? ''), priority: String(task.priority ?? ''),
    dueDate: task.dueDate instanceof Date ? task.dueDate : null, completedAt: task.completedAt instanceof Date ? task.completedAt : null,
    updatedAt: task.updatedAt instanceof Date ? task.updatedAt : now, assignees: Array.isArray(task.assignees) ? task.assignees.map(String) : [],
  }))
  const metrics: ProjectMetrics = {
    totalTasks, completedTasks,
    pendingTasks: Number(statusDistribution.todo ?? 0) + Number(statusDistribution['in-review'] ?? 0),
    inProgressTasks: Number(groups.inProgress ?? 0), overdueTasks: Number(groups.overdue ?? 0),
    completionPercentage: calculateCompletionPercentage(completedTasks, totalTasks),
    statusDistribution, priorityDistribution, assignedTasks: Number(groups.assigned ?? 0), unassignedTasks: Number(groups.unassigned ?? 0),
    assigneeDistribution: facet?.assignees ?? [],
    upcomingDeadlines: relatedDetails(facet?.upcoming ?? []),
    recentlyCompleted: relatedDetails(facet?.recentlyCompleted ?? []),
    tasksWithoutAssignees: relatedDetails(facet?.unassignedTasks ?? []),
    missingDeadlineTasks: relatedDetails(facet?.missingDeadlineTasks ?? []),
    overdueDeadlineTasks: relatedDetails(facet?.overdueDeadlineTasks ?? []),
    missingDeadlines: Number(groups.missingDue ?? 0), overdueDeadlines: Number(groups.overdue ?? 0),
  }
  return {
    project: { id: project._id.toString(), name: project.name, description: project.description ?? '', status: project.status, priority: project.priority, createdAt: project.createdAt, updatedAt: project.updatedAt, dueDate: project.dueDate ?? null },
    snapshotAt: now,
    metrics,
    tasks: [...new Map([...details, ...metrics.upcomingDeadlines, ...metrics.recentlyCompleted, ...metrics.tasksWithoutAssignees, ...metrics.missingDeadlineTasks, ...metrics.overdueDeadlineTasks].map((task) => [task.id, task])).values()],
  }
}
