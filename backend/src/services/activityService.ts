import { Types } from 'mongoose'
import Activity, { type ActivityDocument, type ActivityType } from '../models/Activity.js'
import Project from '../models/Project.js'
import Workspace from '../models/Workspace.js'
import { publishUserEvent } from '../realtime/socketServer.js'

interface RecordActivityInput {
  actorId: string
  recipientIds: string[]
  workspaceId: string
  projectId?: string
  taskId?: string
  type: ActivityType
  message: string
  sourceId: string
}

function publicActivity(activity: ActivityDocument) {
  const actor = activity.actor as unknown as { _id: Types.ObjectId; name: string; avatar?: string }
  return {
    id: activity.id,
    actor: { id: actor._id.toString(), name: actor.name, avatar: actor.avatar ?? null },
    workspace: activity.workspace.toString(),
    project: activity.project?.toString() ?? null,
    task: activity.task?.toString() ?? null,
    type: activity.type,
    message: activity.message,
    readAt: activity.readAt ?? null,
    createdAt: activity.createdAt,
  }
}

export async function recordActivity(input: RecordActivityInput): Promise<void> {
  const recipients = [...new Set(input.recipientIds)].filter((id) => id !== input.actorId)
  await Promise.all(recipients.map(async (recipientId) => {
    const eventKey = `${input.type}:${input.sourceId}:${recipientId}`
    try {
      if (input.type === 'message:received' || input.type === 'message:reply') {
        const isMember = await Workspace.exists({ _id: input.workspaceId, 'members.user': recipientId })
        if (!isMember) return
        if (input.projectId && !await Project.exists({ _id: input.projectId, workspace: input.workspaceId })) return
      }
      const activity = await Activity.create({
        recipient: new Types.ObjectId(recipientId),
        actor: new Types.ObjectId(input.actorId),
        workspace: new Types.ObjectId(input.workspaceId),
        ...(input.projectId ? { project: new Types.ObjectId(input.projectId) } : {}),
        ...(input.taskId ? { task: new Types.ObjectId(input.taskId) } : {}),
        type: input.type,
        message: input.message,
        eventKey,
      })
      await activity.populate<{ actor: { _id: Types.ObjectId; name: string; avatar?: string } }>('actor', 'name avatar')
      publishUserEvent(recipientId, 'notification:new', { notification: publicActivity(activity) })
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) return
      // Activity persistence must not turn a successful domain write into a failed REST response.
      console.error('Unable to persist an activity notification.')
    }
  }))
}
