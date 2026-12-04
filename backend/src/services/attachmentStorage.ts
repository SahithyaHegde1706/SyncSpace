import { randomUUID } from 'node:crypto'
import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary'
import type { AttachmentResourceType } from '../models/AttachmentUpload.js'

export interface StoredAttachment {
  publicId: string
  resourceType: AttachmentResourceType
  url: string
  format: string
}

export class AttachmentStorageConfigurationError extends Error {
  constructor() {
    super('Cloudinary storage is not configured.')
    this.name = 'AttachmentStorageConfigurationError'
  }
}

function configureCloudinary(): void {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME
  const apiKey = process.env.CLOUDINARY_API_KEY
  const apiSecret = process.env.CLOUDINARY_API_SECRET
  if (!cloudName || !apiKey || !apiSecret) throw new AttachmentStorageConfigurationError()
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true })
}

export function isAttachmentStorageConfigured(): boolean {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
}

export function uploadAttachment(
  buffer: Buffer,
  options: { workspaceId: string; projectId: string | null; userId: string; resourceType: AttachmentResourceType },
): Promise<StoredAttachment> {
  configureCloudinary()
  const folder = `syncspace/workspaces/${options.workspaceId}/conversations/${options.projectId ?? 'general'}`
  const publicId = randomUUID()
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        public_id: publicId,
        resource_type: options.resourceType,
        type: 'authenticated',
        overwrite: false,
        unique_filename: false,
        use_filename: false,
        context: { uploaded_by: options.userId },
      },
      (error, result?: UploadApiResponse) => {
        if (error || !result) {
          reject(error ?? new Error('Cloudinary upload failed.'))
          return
        }
        resolve({
          publicId: result.public_id,
          resourceType: options.resourceType,
          url: result.secure_url,
          format: result.format,
        })
      },
    )
    stream.end(buffer)
  })
}

export function createAttachmentDeliveryUrl(publicId: string, resourceType: AttachmentResourceType, format: string): string {
  configureCloudinary()
  return cloudinary.utils.private_download_url(publicId, format, {
    resource_type: resourceType,
    type: 'authenticated',
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
    attachment: false,
  })
}

export async function deleteStoredAttachment(publicId: string, resourceType: AttachmentResourceType): Promise<void> {
  configureCloudinary()
  const result = await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, type: 'authenticated', invalidate: true })
  if (result.result !== 'ok' && result.result !== 'not found') {
    throw new Error('Cloudinary asset deletion failed.')
  }
}
