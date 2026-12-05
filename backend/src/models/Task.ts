import { HydratedDocument, model, Schema, Types } from 'mongoose'

export type TaskStatus = 'todo' | 'in-progress' | 'in-review' | 'completed'
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent'

export interface TaskFields {
  title: string
  description?: string
  project: Types.ObjectId
  createdBy: Types.ObjectId
  assignees: Types.ObjectId[]
  status: TaskStatus
  priority: TaskPriority
  startDate?: Date
  dueDate?: Date
  completedAt?: Date
  creationRequestKey?: string
  creationRequestFingerprint?: string
  meetingActionKey?: string
  createdAt: Date
  updatedAt: Date
}

export type TaskDocument = HydratedDocument<TaskFields>

const taskSchema = new Schema<TaskFields>(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 150,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 3000,
    },
    project: {
      type: Schema.Types.ObjectId,
      ref: 'Project',
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    assignees: {
      type: [{ type: Schema.Types.ObjectId, ref: 'User', required: true }],
      default: [],
    },
    status: {
      type: String,
      enum: ['todo', 'in-progress', 'in-review', 'completed'],
      required: true,
      default: 'todo',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high', 'urgent'],
      required: true,
      default: 'medium',
    },
    startDate: {
      type: Date,
    },
    dueDate: {
      type: Date,
    },
    completedAt: {
      type: Date,
    },
    creationRequestKey: { type: String, maxlength: 100, select: false },
    creationRequestFingerprint: { type: String, maxlength: 64, select: false },
    meetingActionKey: { type: String, maxlength: 64, select: false },
  },
  { timestamps: true },
)

taskSchema.pre('validate', function validateTask(this: TaskDocument) {
  if (!Array.isArray(this.assignees)) {
    this.invalidate('assignees', 'Assignees must be an array of users.')
  } else {
    const assigneeIds = this.assignees.map((assignee) => assignee.toString())
    if (assigneeIds.length !== new Set(assigneeIds).size) {
      this.invalidate('assignees', 'A user can only be assigned to a task once.')
    }
  }

  if (this.startDate && this.dueDate && this.dueDate < this.startDate) {
    this.invalidate('dueDate', 'Due date cannot be earlier than the start date.')
  }
})

taskSchema.index({ project: 1, status: 1, dueDate: 1 })
taskSchema.index({ assignees: 1 })
taskSchema.index({ status: 1 })
taskSchema.index({ dueDate: 1 })
taskSchema.index(
  { createdBy: 1, creationRequestKey: 1 },
  { unique: true, partialFilterExpression: { creationRequestKey: { $type: 'string' } } },
)
taskSchema.index({ meetingActionKey: 1 }, { unique: true, partialFilterExpression: { meetingActionKey: { $type: 'string' } } })

const Task = model<TaskFields>('Task', taskSchema)

export default Task
