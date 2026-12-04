import { HydratedDocument, model, Schema, Types } from 'mongoose'

export type ProjectStatus = 'planning' | 'active' | 'on-hold' | 'completed'
export type ProjectPriority = 'low' | 'medium' | 'high'

export interface ProjectFields {
  name: string
  description?: string
  workspace: Types.ObjectId
  createdBy: Types.ObjectId
  status: ProjectStatus
  priority: ProjectPriority
  startDate?: Date
  dueDate?: Date
  createdAt: Date
  updatedAt: Date
}

export type ProjectDocument = HydratedDocument<ProjectFields>

const projectSchema = new Schema<ProjectFields>(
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
      maxlength: 2000,
    },
    workspace: {
      type: Schema.Types.ObjectId,
      ref: 'Workspace',
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: ['planning', 'active', 'on-hold', 'completed'],
      required: true,
      default: 'planning',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      required: true,
      default: 'medium',
    },
    startDate: {
      type: Date,
    },
    dueDate: {
      type: Date,
    },
  },
  { timestamps: true },
)

projectSchema.pre('validate', function validateProjectDates(this: ProjectDocument) {
  if (this.startDate && this.dueDate && this.dueDate < this.startDate) {
    this.invalidate('dueDate', 'Due date cannot be earlier than the start date.')
  }
})

projectSchema.index({ workspace: 1, status: 1, createdAt: -1 })
projectSchema.index({ createdBy: 1, createdAt: -1 })
projectSchema.index({ status: 1, dueDate: 1 })

const Project = model<ProjectFields>('Project', projectSchema)

export default Project
