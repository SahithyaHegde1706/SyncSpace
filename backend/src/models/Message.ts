import { HydratedDocument, model, Schema, Types } from 'mongoose'
import Project from './Project.js'

const maxContentLength = 5000

export interface MessageAttachment {
  url: string
  fileName: string
  mimeType: string
  sizeBytes: number
  uploadId?: Types.ObjectId
  assetId?: string
  resourceType?: 'image' | 'raw'
  format?: string
}

export interface MessageFields {
  workspace: Types.ObjectId
  project?: Types.ObjectId
  sender: Types.ObjectId
  content?: string
  replyTo?: Types.ObjectId
  attachments: MessageAttachment[]
  editedAt?: Date
  deletedAt?: Date
  createdAt: Date
  updatedAt: Date
}

export type MessageDocument = HydratedDocument<MessageFields>

const legacyAttachmentSchema = new Schema<MessageAttachment>({}, { _id: false, strict: false })

const messageSchema = new Schema<MessageFields>(
  {
    workspace: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    project: {
      type: Schema.Types.ObjectId,
      ref: 'Project',
    },
    sender: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    content: {
      type: String,
      trim: true,
      maxlength: maxContentLength,
    },
    replyTo: {
      type: Schema.Types.ObjectId,
      ref: 'Message',
    },
    attachments: {
      // Retain legacy attachment metadata without validating or delivering it.
      // This lets text edits and soft deletes continue to work on old records.
      type: [legacyAttachmentSchema],
      default: [],
    },
    editedAt: {
      type: Date,
    },
    deletedAt: {
      type: Date,
    },
  },
  { timestamps: true },
)

messageSchema.pre('validate', async function validateMessageConversation(this: MessageDocument) {
  const hasLegacyAttachments = Array.isArray(this.attachments) && this.attachments.length > 0
  if (!this.content?.trim() && !hasLegacyAttachments) {
    this.invalidate('content', 'A message must contain text or at least one valid attachment.')
  }

  if (this.project && this.workspace) {
    const project = await Project.findById(this.project).select('workspace').lean()
    if (!project || project.workspace.toString() !== this.workspace.toString()) {
      this.invalidate('project', 'Project must belong to the same workspace as the message.')
    }
  }

  if (this.replyTo && this.workspace) {
    const parent = await model<MessageFields>('Message').findById(this.replyTo).select('workspace project').lean()
    const sameWorkspace = parent?.workspace.toString() === this.workspace.toString()
    const parentProject = parent?.project?.toString() ?? null
    const messageProject = this.project?.toString() ?? null
    if (!parent || !sameWorkspace || parentProject !== messageProject) {
      this.invalidate('replyTo', 'Reply target must belong to the same conversation.')
    }
  }
})

messageSchema.index({ workspace: 1, createdAt: -1, _id: -1 })
messageSchema.index({ project: 1, createdAt: -1, _id: -1 })
messageSchema.index({ sender: 1, createdAt: -1 })
messageSchema.index({ workspace: 1, project: 1, createdAt: 1, _id: 1 })

const Message = model<MessageFields>('Message', messageSchema)

export default Message
