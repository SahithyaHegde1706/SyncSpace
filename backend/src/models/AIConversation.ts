import { model, Schema, Types, type HydratedDocument } from 'mongoose'

export interface AIConversationFields {
  workspace: Types.ObjectId
  user: Types.ObjectId
  title: string
  lastMessageAt: Date
  summary?: {
    overview: string
    keyDiscussionPoints: string[]
    decisionsMade: string[]
    actionItems: string[]
    unresolvedQuestions: string[]
    importantContext: string[]
    generatedAt: Date
    summarizedMessageCount: number
    totalMessageCount: number
    lastSummarizedMessage: Types.ObjectId
    isPartial: boolean
    isStale: boolean
  }
  createdAt: Date
  updatedAt: Date
}

export type AIConversationDocument = HydratedDocument<AIConversationFields>

const aiConversationSchema = new Schema<AIConversationFields>(
  {
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true, trim: true, minlength: 1, maxlength: 80, default: 'New conversation' },
    lastMessageAt: { type: Date, required: true, default: Date.now },
    summary: {
      overview: { type: String, required: true, maxlength: 1_200 },
      keyDiscussionPoints: { type: [String], default: [], validate: (items: string[]) => items.length <= 8 },
      decisionsMade: { type: [String], default: [], validate: (items: string[]) => items.length <= 8 },
      actionItems: { type: [String], default: [], validate: (items: string[]) => items.length <= 8 },
      unresolvedQuestions: { type: [String], default: [], validate: (items: string[]) => items.length <= 8 },
      importantContext: { type: [String], default: [], validate: (items: string[]) => items.length <= 8 },
      generatedAt: { type: Date, required: true },
      summarizedMessageCount: { type: Number, required: true, min: 0 },
      totalMessageCount: { type: Number, required: true, min: 0 },
      lastSummarizedMessage: { type: Schema.Types.ObjectId, required: true },
      isPartial: { type: Boolean, required: true, default: false },
      isStale: { type: Boolean, required: true, default: false },
    },
  },
  { timestamps: true },
)

aiConversationSchema.index({ workspace: 1, user: 1, lastMessageAt: -1 })

const AIConversation = model<AIConversationFields>('AIConversation', aiConversationSchema)

export default AIConversation
