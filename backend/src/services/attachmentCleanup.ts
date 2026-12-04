import AttachmentUpload from '../models/AttachmentUpload.js'
import Message from '../models/Message.js'
import { deleteStoredAttachment, isAttachmentStorageConfigured } from './attachmentStorage.js'

export async function cleanupDeletedMessageAttachments(messageId: string): Promise<void> {
  if (!isAttachmentStorageConfigured()) return
  const message = await Message.findById(messageId).select('deletedAt attachments')
  if (!message?.deletedAt || message.attachments.length === 0) return
  for (const attachment of message.attachments) {
    if (!attachment.assetId || !attachment.resourceType) continue
    try {
      await deleteStoredAttachment(attachment.assetId, attachment.resourceType)
      await Message.updateOne(
        { _id: message._id, deletedAt: { $exists: true } },
        { $pull: { attachments: { assetId: attachment.assetId } } },
        { timestamps: false },
      )
    } catch {
      // The periodic sweep retries failed provider deletions without exposing file URLs.
    }
  }
}

export async function cleanupExpiredAttachmentUploads(): Promise<void> {
  if (!isAttachmentStorageConfigured()) return
  const expired = await AttachmentUpload.find({ expiresAt: { $lte: new Date() } }).limit(50)
  for (const upload of expired) {
    const message = await Message.findOne({ 'attachments.uploadId': upload._id }).select('_id')
    if (message) {
      if (upload.status === 'pending') {
        await AttachmentUpload.updateOne({ _id: upload._id }, { $set: { status: 'attached', message: message._id } })
      } else {
        await upload.deleteOne()
      }
      continue
    }
    try {
      await deleteStoredAttachment(upload.publicId, upload.resourceType)
      await upload.deleteOne()
    } catch {
      // Keep the record so a later sweep can retry.
    }
  }
}

export async function cleanupSoftDeletedMessageAssets(): Promise<void> {
  if (!isAttachmentStorageConfigured()) return
  const deleted = await Message.find({ deletedAt: { $exists: true }, 'attachments.assetId': { $exists: true } })
    .select('_id')
    .limit(50)
  for (const message of deleted) await cleanupDeletedMessageAttachments(message._id.toString())
}

export function startAttachmentCleanup(): void {
  const run = () => {
    void Promise.all([cleanupExpiredAttachmentUploads(), cleanupSoftDeletedMessageAssets()]).catch(() => undefined)
  }
  run()
  const timer = setInterval(run, 60 * 60 * 1000)
  timer.unref()
}
