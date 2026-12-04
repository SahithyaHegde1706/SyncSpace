import { model, Schema, Types } from 'mongoose'

export type WorkspaceInvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired'

export interface WorkspaceInvitationFields {
  workspace: Types.ObjectId
  email: string
  invitedBy: Types.ObjectId
  tokenHash: string
  status: WorkspaceInvitationStatus
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
}

const workspaceInvitationSchema = new Schema<WorkspaceInvitationFields>(
  {
    workspace: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    invitedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'revoked', 'expired'],
      required: true,
      default: 'pending',
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true },
)

workspaceInvitationSchema.index(
  { workspace: 1, email: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending' },
    name: 'unique_pending_workspace_invitation',
  },
)
workspaceInvitationSchema.index({ workspace: 1, status: 1, expiresAt: 1 })
workspaceInvitationSchema.index({ invitedBy: 1, createdAt: -1 })

workspaceInvitationSchema.set('toJSON', {
  transform(_document, returnedObject) {
    delete (returnedObject as unknown as Record<string, unknown>).tokenHash
    return returnedObject
  },
})

const WorkspaceInvitation = model<WorkspaceInvitationFields>(
  'WorkspaceInvitation',
  workspaceInvitationSchema,
)

export default WorkspaceInvitation
