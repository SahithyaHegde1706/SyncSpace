import type { RequestHandler } from 'express'
import mongoose, { Types } from 'mongoose'
import Activity from '../models/Activity.js'
import Project from '../models/Project.js'
import Workspace from '../models/Workspace.js'
import { publishUserEvent } from '../realtime/socketServer.js'

const chatActivityTypes = ['message:received', 'message:reply'] as const

type ChatActivityAccessFields = { type: string; workspace: Types.ObjectId; project?: Types.ObjectId }

async function filterAccessibleChatActivities<T extends ChatActivityAccessFields>(recipientId: string, activities: T[]): Promise<T[]> {
  const chatActivities = activities.filter((activity) => chatActivityTypes.includes(activity.type as typeof chatActivityTypes[number]))
  if (!chatActivities.length) return activities
  const workspaceIds = [...new Set(chatActivities.map((activity) => activity.workspace.toString()))]
  const accessibleWorkspaces = await Workspace.find({ _id: { $in: workspaceIds }, 'members.user': recipientId }).select('_id').lean()
  const accessibleWorkspaceIds = new Set(accessibleWorkspaces.map((workspace) => workspace._id.toString()))
  const projectIds = [...new Set(chatActivities.flatMap((activity) => activity.project ? [activity.project.toString()] : []))]
  const accessibleProjects = projectIds.length && accessibleWorkspaceIds.size
    ? await Project.find({ _id: { $in: projectIds }, workspace: { $in: [...accessibleWorkspaceIds] } }).select('_id workspace').lean()
    : []
  const projectWorkspaceById = new Map(accessibleProjects.map((project) => [project._id.toString(), project.workspace.toString()]))
  return activities.filter((activity) => {
    if (!chatActivityTypes.includes(activity.type as typeof chatActivityTypes[number])) return true
    if (!accessibleWorkspaceIds.has(activity.workspace.toString())) return false
    return !activity.project || projectWorkspaceById.get(activity.project.toString()) === activity.workspace.toString()
  })
}

async function canAccessChatActivity(recipientId: string, activity: ChatActivityAccessFields): Promise<boolean> {
  const accessible = await filterAccessibleChatActivities(recipientId, [activity])
  return accessible.length === 1
}

function publicActivity(activity: {
  _id: Types.ObjectId
  actor: unknown
  workspace: Types.ObjectId
  project?: Types.ObjectId
  task?: Types.ObjectId
  type: string
  message: string
  readAt?: Date
  createdAt: Date
}) {
  const actor = activity.actor as { _id?: Types.ObjectId; name?: string; avatar?: string } | null
  return {
    id: activity._id.toString(),
    actor: actor?._id ? { id: actor._id.toString(), name: actor.name ?? 'SyncSpace member', avatar: actor.avatar ?? null } : null,
    workspace: activity.workspace.toString(),
    project: activity.project?.toString() ?? null,
    task: activity.task?.toString() ?? null,
    type: activity.type,
    message: activity.message,
    readAt: activity.readAt ?? null,
    createdAt: activity.createdAt,
  }
}

export const listNotifications: RequestHandler = async (request, response) => {
  try {
    const limitRaw = request.query.limit
    const limit = typeof limitRaw === 'string' && /^\d+$/.test(limitRaw) ? Math.min(Math.max(Number(limitRaw), 1), 100) : 30
    const [generalActivities, chatActivities] = await Promise.all([
      Activity.find({ recipient: request.auth!.userId, type: { $nin: chatActivityTypes } })
        .sort({ createdAt: -1 }).limit(limit).populate('actor', 'name avatar').lean(),
      Activity.find({ recipient: request.auth!.userId, type: { $in: chatActivityTypes } })
        .sort({ createdAt: -1 }).limit(limit).populate('actor', 'name avatar').lean(),
    ])
    const visibleChatActivities = await filterAccessibleChatActivities(request.auth!.userId, chatActivities)
    const visibleActivities = [...generalActivities, ...visibleChatActivities]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, limit)
    return response.status(200).json({ success: true, notifications: visibleActivities.map((activity) => publicActivity(activity)) })
  } catch {
    return response.status(500).json({ success: false, message: 'Unable to retrieve notifications.' })
  }
}

export const unreadNotificationCount: RequestHandler = async (request, response) => {
  try {
    const [otherCount, chatActivities] = await Promise.all([
      Activity.countDocuments({ recipient: request.auth!.userId, readAt: { $exists: false }, type: { $nin: chatActivityTypes } }),
      Activity.find({ recipient: request.auth!.userId, readAt: { $exists: false }, type: { $in: chatActivityTypes } }).select('type workspace project').lean(),
    ])
    const visibleChatActivities = await filterAccessibleChatActivities(request.auth!.userId, chatActivities)
    const count = otherCount + visibleChatActivities.length
    return response.status(200).json({ success: true, count })
  } catch {
    return response.status(500).json({ success: false, message: 'Unable to retrieve unread notifications.' })
  }
}

export const markNotificationRead: RequestHandler = async (request, response) => {
  const id = typeof request.params.notificationId === 'string' ? request.params.notificationId : ''
  if (!mongoose.isObjectIdOrHexString(id)) return response.status(400).json({ success: false, message: 'Invalid notification ID.' })
  try {
    const existing = await Activity.findOne({ _id: id, recipient: request.auth!.userId }).select('type workspace project').lean()
    if (!existing) return response.status(404).json({ success: false, message: 'Notification not found.' })
    if (chatActivityTypes.includes(existing.type as typeof chatActivityTypes[number])
      && !await canAccessChatActivity(request.auth!.userId, existing)) {
      return response.status(404).json({ success: false, message: 'Notification not found.' })
    }
    const activity = await Activity.findOneAndUpdate(
      { _id: id, recipient: request.auth!.userId, readAt: { $exists: false } },
      { $set: { readAt: new Date() } },
      { new: true },
    ).lean()
    if (!activity) {
      const exists = await Activity.exists({ _id: id, recipient: request.auth!.userId })
      return response.status(exists ? 200 : 404).json({ success: Boolean(exists), message: exists ? 'Notification already read.' : 'Notification not found.' })
    }
    publishUserEvent(request.auth!.userId, 'notification:read', { notificationId: activity._id.toString(), readAt: activity.readAt!.toISOString() })
    return response.status(200).json({ success: true, notification: publicActivity(activity) })
  } catch {
    return response.status(500).json({ success: false, message: 'Unable to update notification.' })
  }
}

export const markAllNotificationsRead: RequestHandler = async (request, response) => {
  try {
    const readAt = new Date()
    const result = await Activity.updateMany({ recipient: request.auth!.userId, readAt: { $exists: false } }, { $set: { readAt } })
    publishUserEvent(request.auth!.userId, 'notification:readAll', { readAt: readAt.toISOString() })
    return response.status(200).json({ success: true, modifiedCount: result.modifiedCount })
  } catch {
    return response.status(500).json({ success: false, message: 'Unable to update notifications.' })
  }
}
