import { model, Schema, Types, type HydratedDocument } from 'mongoose'

export type MeetingNoteSource = 'workspace' | 'project'
export type MeetingDecisionKind = 'confirmed' | 'proposed'
export type MeetingTaskPriority = 'low' | 'medium' | 'high' | 'urgent'

export interface MeetingNotePoint {
  id: string
  text: string
  evidence: string
  sourceMessageIds: Types.ObjectId[]
}

export interface MeetingNoteDecision extends MeetingNotePoint {
  kind: MeetingDecisionKind
}

export interface MeetingNoteActionItem {
  id: string
  title: string
  description: string
  evidence: string
  sourceMessageIds: Types.ObjectId[]
  assignee?: Types.ObjectId | null
  assigneeName?: string | null
  dueDate?: Date | null
  priority?: MeetingTaskPriority | null
  task?: Types.ObjectId | null
}

export interface MeetingNoteFields {
  workspace: Types.ObjectId
  project?: Types.ObjectId | null
  source: MeetingNoteSource
  createdBy: Types.ObjectId
  title: string
  meetingDate?: Date | null
  overview: string
  discussionPoints: MeetingNotePoint[]
  decisions: MeetingNoteDecision[]
  actionItems: MeetingNoteActionItem[]
  unresolvedQuestions: MeetingNotePoint[]
  followUpTopics: MeetingNotePoint[]
  sourceMessageIds: Types.ObjectId[]
  createdAt: Date
  updatedAt: Date
}

export type MeetingNoteDocument = HydratedDocument<MeetingNoteFields>

const pointSchema = new Schema<MeetingNotePoint>({
  id: { type: String, required: true, trim: true, maxlength: 36 },
  text: { type: String, required: true, trim: true, maxlength: 500 },
  evidence: { type: String, trim: true, maxlength: 300, default: '' },
  sourceMessageIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Message' }], default: [] },
}, { _id: false })

const decisionSchema = new Schema<MeetingNoteDecision>({
  id: { type: String, required: true, trim: true, maxlength: 36 },
  text: { type: String, required: true, trim: true, maxlength: 500 },
  evidence: { type: String, trim: true, maxlength: 300, default: '' },
  sourceMessageIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Message' }], default: [] },
  kind: { type: String, enum: ['confirmed', 'proposed'], required: true },
}, { _id: false })

const actionItemSchema = new Schema<MeetingNoteActionItem>({
  id: { type: String, required: true, trim: true, maxlength: 36 },
  title: { type: String, required: true, trim: true, minlength: 1, maxlength: 150 },
  description: { type: String, trim: true, maxlength: 1_000, default: '' },
  evidence: { type: String, trim: true, maxlength: 300, default: '' },
  sourceMessageIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Message' }], default: [] },
  assignee: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  assigneeName: { type: String, trim: true, maxlength: 100, default: null },
  dueDate: { type: Date, default: null },
  priority: { type: String, enum: ['low', 'medium', 'high', 'urgent', null], default: null },
  task: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
}, { _id: false })

const meetingNoteSchema = new Schema<MeetingNoteFields>({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', default: null },
  source: { type: String, enum: ['workspace', 'project'], required: true },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, minlength: 1, maxlength: 120 },
  meetingDate: { type: Date, default: null },
  overview: { type: String, required: true, trim: true, maxlength: 2_000 },
  discussionPoints: { type: [pointSchema], default: [] },
  decisions: { type: [decisionSchema], default: [] },
  actionItems: { type: [actionItemSchema], default: [] },
  unresolvedQuestions: { type: [pointSchema], default: [] },
  followUpTopics: { type: [pointSchema], default: [] },
  sourceMessageIds: { type: [{ type: Schema.Types.ObjectId, ref: 'Message' }], default: [] },
}, { timestamps: true })

meetingNoteSchema.index({ workspace: 1, updatedAt: -1 })
meetingNoteSchema.index({ workspace: 1, project: 1, updatedAt: -1 })
meetingNoteSchema.index({ workspace: 1, createdBy: 1, updatedAt: -1 })

const MeetingNote = model<MeetingNoteFields>('MeetingNote', meetingNoteSchema)

export default MeetingNote
