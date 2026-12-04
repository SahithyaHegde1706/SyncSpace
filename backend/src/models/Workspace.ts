import { HydratedDocument, model, Schema, Types } from 'mongoose'

export type WorkspaceVisibility = 'private' | 'public'
export type WorkspaceMemberRole = 'owner' | 'admin' | 'member'

export interface WorkspaceMembership {
  user: Types.ObjectId
  role: WorkspaceMemberRole
  joinedAt: Date
}

export interface WorkspaceFields {
  name: string
  description?: string
  owner: Types.ObjectId
  members: WorkspaceMembership[]
  visibility: WorkspaceVisibility
  createdAt: Date
  updatedAt: Date
}

export type WorkspaceDocument = HydratedDocument<WorkspaceFields>

const membershipSchema = new Schema<WorkspaceMembership>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ['owner', 'admin', 'member'],
      required: true,
      default: 'member',
    },
    joinedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { _id: false },
)

const workspaceSchema = new Schema<WorkspaceFields>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    owner: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    members: {
      type: [membershipSchema],
      default: [],
    },
    visibility: {
      type: String,
      enum: ['private', 'public'],
      required: true,
      default: 'private',
    },
  },
  { timestamps: true },
)

workspaceSchema.pre('validate', function ensureOwnerMembership(this: WorkspaceDocument) {
  const ownerId = this.owner?.toString()
  if (!ownerId) return

  const ownerMembership = this.members.find((member) => member.user.toString() === ownerId)
  if (ownerMembership) {
    ownerMembership.role = 'owner'
  } else {
    this.members.unshift({
      user: this.owner,
      role: 'owner',
      joinedAt: new Date(),
    })
  }

  const memberIds = this.members.map((member) => member.user.toString())
  if (memberIds.length !== new Set(memberIds).size) {
    this.invalidate('members', 'A user can only be a member of a workspace once.')
  }

  const ownerMembers = this.members.filter((member) => member.role === 'owner')
  if (ownerMembers.length !== 1 || ownerMembers[0]?.user.toString() !== ownerId) {
    this.invalidate('members', 'The workspace owner must be its only owner member.')
  }
})

workspaceSchema.index({ owner: 1, createdAt: -1 })
workspaceSchema.index({ 'members.user': 1, createdAt: -1 })

const Workspace = model<WorkspaceFields>('Workspace', workspaceSchema)

export default Workspace
