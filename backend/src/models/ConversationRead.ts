import { HydratedDocument, model, Schema, Types } from 'mongoose'
import Message from './Message.js'
import Project from './Project.js'
import Workspace from './Workspace.js'

export interface ConversationReadFields {
  user: Types.ObjectId
  workspace: Types.ObjectId
  project?: Types.ObjectId
  lastReadMessage?: Types.ObjectId
  /** Message creation time, used with the ObjectId as a stable monotonic cursor. */
  lastReadMessageAt?: Date
  /** Wall-clock time when the user last advanced their read position. */
  lastReadAt?: Date
  createdAt: Date
  updatedAt: Date
}

export type ConversationReadDocument = HydratedDocument<ConversationReadFields>

const conversationReadSchema = new Schema<ConversationReadFields>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    project: { type: Schema.Types.ObjectId, ref: 'Project' },
    lastReadMessage: { type: Schema.Types.ObjectId, ref: 'Message' },
    lastReadMessageAt: { type: Date },
    lastReadAt: { type: Date },
  },
  { timestamps: true },
)

conversationReadSchema.pre('validate', async function validateConversationRead(this: ConversationReadDocument) {
  if (Boolean(this.lastReadMessage) !== Boolean(this.lastReadMessageAt) || Boolean(this.lastReadMessage) !== Boolean(this.lastReadAt)) {
    this.invalidate('lastReadMessage', 'Last-read message and timestamps must be provided together.')
    return
  }

  const workspace = await Workspace.findOne({
    _id: this.workspace,
    'members.user': this.user,
  }).select('_id').lean()
  if (!workspace) this.invalidate('user', 'Only current workspace members can store a read position.')

  if (this.project) {
    const project = await Project.findById(this.project).select('workspace').lean()
    if (!project || project.workspace.toString() !== this.workspace.toString()) {
      this.invalidate('project', 'Project must belong to the same workspace as the read position.')
    }
  }

  if (this.lastReadMessage && this.lastReadMessageAt) {
    const message = await Message.findById(this.lastReadMessage).select('workspace project createdAt').lean()
    const messageProject = message?.project?.toString() ?? null
    const readProject = this.project?.toString() ?? null
    if (!message || message.workspace.toString() !== this.workspace.toString() || messageProject !== readProject) {
      this.invalidate('lastReadMessage', 'Last-read message must belong to this conversation.')
    } else if (message.createdAt.getTime() !== this.lastReadMessageAt.getTime()) {
      this.invalidate('lastReadMessageAt', 'Last-read message timestamp must match the message creation time.')
    }
  }
})

conversationReadSchema.index({ user: 1, workspace: 1, project: 1 }, { unique: true })
conversationReadSchema.index({ workspace: 1, project: 1, lastReadMessageAt: -1 })

const ConversationRead = model<ConversationReadFields>('ConversationRead', conversationReadSchema)

export default ConversationRead
