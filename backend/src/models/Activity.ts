import { HydratedDocument, model, Schema, Types } from 'mongoose'

export type ActivityType =
  | 'task-created'
  | 'task-assigned'
  | 'task-status-changed'
  | 'task-updated'
  | 'project-created'
  | 'project-updated'
  | 'workspace-invitation-accepted'
  | 'workspace-member-added'
  | 'workspace-role-changed'
  | 'message:received'
  | 'message:reply'

export interface ActivityFields {
  recipient: Types.ObjectId
  actor: Types.ObjectId
  workspace: Types.ObjectId
  project?: Types.ObjectId
  task?: Types.ObjectId
  type: ActivityType
  message: string
  eventKey: string
  readAt?: Date
  createdAt: Date
  updatedAt: Date
}

export type ActivityDocument = HydratedDocument<ActivityFields>

const activitySchema = new Schema<ActivityFields>(
  {
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    project: { type: Schema.Types.ObjectId, ref: 'Project' },
    task: { type: Schema.Types.ObjectId, ref: 'Task' },
    type: {
      type: String,
      enum: ['task-created', 'task-assigned', 'task-status-changed', 'task-updated', 'project-created', 'project-updated', 'workspace-invitation-accepted', 'workspace-member-added', 'workspace-role-changed', 'message:received', 'message:reply'],
      required: true,
    },
    message: { type: String, required: true, trim: true, maxlength: 220 },
    eventKey: { type: String, required: true, maxlength: 180 },
    readAt: { type: Date },
  },
  { timestamps: true },
)

activitySchema.index({ recipient: 1, createdAt: -1 })
activitySchema.index({ recipient: 1, readAt: 1, createdAt: -1 })
activitySchema.index({ recipient: 1, eventKey: 1 }, { unique: true })

export default model<ActivityFields>('Activity', activitySchema)
