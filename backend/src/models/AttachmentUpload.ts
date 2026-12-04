import { HydratedDocument, model, Schema, Types } from 'mongoose'

export type AttachmentResourceType = 'image' | 'raw'
export type AttachmentUploadStatus = 'pending' | 'attached'

export interface AttachmentUploadFields {
  user: Types.ObjectId
  workspace: Types.ObjectId
  project?: Types.ObjectId
  publicId: string
  resourceType: AttachmentResourceType
  format: string
  url: string
  fileName: string
  mimeType: string
  sizeBytes: number
  status: AttachmentUploadStatus
  message?: Types.ObjectId
  expiresAt: Date
  createdAt: Date
  updatedAt: Date
}

export type AttachmentUploadDocument = HydratedDocument<AttachmentUploadFields>

const attachmentUploadSchema = new Schema<AttachmentUploadFields>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
    project: { type: Schema.Types.ObjectId, ref: 'Project' },
    publicId: { type: String, required: true, trim: true, unique: true },
    resourceType: { type: String, required: true, enum: ['image', 'raw'] },
    format: { type: String, required: true, trim: true, lowercase: true, maxlength: 16 },
    url: {
      type: String,
      required: true,
      validate: {
        validator(value: string) {
          try {
            const parsed = new URL(value)
            return parsed.protocol === 'https:' && parsed.hostname === 'res.cloudinary.com'
          } catch {
            return false
          }
        },
        message: 'Attachment URL must be a secure Cloudinary URL.',
      },
    },
    fileName: { type: String, required: true, trim: true, minlength: 1, maxlength: 255 },
    mimeType: { type: String, required: true, trim: true, lowercase: true, maxlength: 127 },
    sizeBytes: { type: Number, required: true, min: 1, max: 25 * 1024 * 1024 },
    status: { type: String, required: true, enum: ['pending', 'attached'], default: 'pending' },
    message: { type: Schema.Types.ObjectId, ref: 'Message' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
)

attachmentUploadSchema.index({ user: 1, workspace: 1, project: 1, status: 1, expiresAt: 1 })
attachmentUploadSchema.index({ status: 1, expiresAt: 1 })

const AttachmentUpload = model<AttachmentUploadFields>('AttachmentUpload', attachmentUploadSchema)

export default AttachmentUpload
