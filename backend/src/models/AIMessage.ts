import { model, Schema, Types, type HydratedDocument } from 'mongoose'

export type AIMessageRole = 'user' | 'assistant'

export interface AIMessageFields {
  conversation: Types.ObjectId
  workspace: Types.ObjectId
  role: AIMessageRole
  content: string
  clientMessageId?: string
  // Retained permissively so legacy stored RAG metadata can be loaded without validation failures.
  sources?: unknown[]
  createdAt: Date
}

export type AIMessageDocument = HydratedDocument<AIMessageFields>

const aiMessageSchema = new Schema<AIMessageFields>(
  {
    conversation: { type: Schema.Types.ObjectId, ref: 'AIConversation', required: true },
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    role: { type: String, enum: ['user', 'assistant'], required: true },
    content: { type: String, required: true, trim: true, minlength: 1, maxlength: 8_000 },
    clientMessageId: { type: String, trim: true, maxlength: 80 },
    sources: { type: [Schema.Types.Mixed], default: undefined, select: false },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { versionKey: false },
)

aiMessageSchema.index({ conversation: 1, createdAt: 1, _id: 1 })
aiMessageSchema.index(
  { conversation: 1, role: 1, clientMessageId: 1 },
  { unique: true, partialFilterExpression: { clientMessageId: { $type: 'string' } } },
)

const AIMessage = model<AIMessageFields>('AIMessage', aiMessageSchema)

export default AIMessage
