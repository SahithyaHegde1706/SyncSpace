import { model, Schema, Types, type HydratedDocument } from 'mongoose'

export type AIUsageScope = 'user' | 'workspace'
export type AIUsageWindow = 'day' | 'minute'

export interface AIUsageFields {
  scope: AIUsageScope
  scopeId: Types.ObjectId
  feature: string
  window: AIUsageWindow
  period: string
  requestCount: number
  successfulRequests: number
  failedRequests: number
  inFlight: number
  inputCharacters: number
  outputCharacters: number
  inputTokens: number
  outputTokens: number
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
}

export type AIUsageDocument = HydratedDocument<AIUsageFields>

const aiUsageSchema = new Schema<AIUsageFields>({
  scope: { type: String, enum: ['user', 'workspace'], required: true },
  scopeId: { type: Schema.Types.ObjectId, required: true },
  feature: { type: String, required: true, maxlength: 64 },
  window: { type: String, enum: ['day', 'minute'], required: true },
  period: { type: String, required: true, maxlength: 16 },
  requestCount: { type: Number, required: true, min: 0, default: 0 },
  successfulRequests: { type: Number, required: true, min: 0, default: 0 },
  failedRequests: { type: Number, required: true, min: 0, default: 0 },
  inFlight: { type: Number, required: true, min: 0, default: 0 },
  inputCharacters: { type: Number, required: true, min: 0, default: 0 },
  outputCharacters: { type: Number, required: true, min: 0, default: 0 },
  inputTokens: { type: Number, required: true, min: 0, default: 0 },
  outputTokens: { type: Number, required: true, min: 0, default: 0 },
  expiresAt: { type: Date, required: true },
}, { timestamps: true, versionKey: false })

aiUsageSchema.index({ scope: 1, scopeId: 1, feature: 1, window: 1, period: 1 }, { unique: true })
aiUsageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

const AIUsage = model<AIUsageFields>('AIUsage', aiUsageSchema)
export default AIUsage
