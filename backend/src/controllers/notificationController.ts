import type { RequestHandler } from 'express'
import mongoose, { Types } from 'mongoose'
import Activity from '../models/Activity.js'
import { publishUserEvent } from '../realtime/socketServer.js'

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
    const activities = await Activity.find({ recipient: request.auth!.userId })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('actor', 'name avatar')
      .lean()
    return response.status(200).json({ success: true, notifications: activities.map((activity) => publicActivity(activity)) })
  } catch {
    return response.status(500).json({ success: false, message: 'Unable to retrieve notifications.' })
  }
}

export const unreadNotificationCount: RequestHandler = async (request, response) => {
  try {
    const count = await Activity.countDocuments({ recipient: request.auth!.userId, readAt: { $exists: false } })
    return response.status(200).json({ success: true, count })
  } catch {
    return response.status(500).json({ success: false, message: 'Unable to retrieve unread notifications.' })
  }
}

export const markNotificationRead: RequestHandler = async (request, response) => {
  const id = typeof request.params.notificationId === 'string' ? request.params.notificationId : ''
  if (!mongoose.isObjectIdOrHexString(id)) return response.status(400).json({ success: false, message: 'Invalid notification ID.' })
  try {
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
