import path from 'node:path'
import type { RequestHandler } from 'express'
import mongoose, { Types } from 'mongoose'
import AttachmentUpload from '../models/AttachmentUpload.js'
import Project from '../models/Project.js'
import { deleteStoredAttachment, uploadAttachment, createAttachmentDeliveryUrl, AttachmentStorageConfigurationError } from '../services/attachmentStorage.js'
import { getWorkspaceAccess } from '../services/workspaceAccess.js'

const maxFileBytes = 25 * 1024 * 1024
const pendingUploadLifetimeMs = 24 * 60 * 60 * 1000
const mimeByExtension: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp',
  '.pdf': 'application/pdf', '.txt': 'text/plain',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

function fail(response: Parameters<RequestHandler>[1], status: number, message: string): void {
  response.status(status).json({ success: false, message })
}

function routeId(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && mongoose.isObjectIdOrHexString(value) ? value : null
}

async function getUploadContext(request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) {
  const workspaceId = routeId(request.params.workspaceId)
  if (!workspaceId) {
    fail(response, 400, 'Workspace ID is invalid.')
    return null
  }
  const projectQuery = request.query.projectId
  if (projectQuery !== undefined && typeof projectQuery !== 'string') {
    fail(response, 400, 'Project ID is invalid.')
    return null
  }
  const projectId = projectQuery === undefined ? null : routeId(projectQuery)
  if (projectQuery !== undefined && !projectId) {
    fail(response, 400, 'Project ID is invalid.')
    return null
  }
  const access = await getWorkspaceAccess(workspaceId, request.auth!.userId)
  if (!access.workspace) {
    fail(response, 404, 'Workspace was not found.')
    return null
  }
  if (!access.role) {
    fail(response, 403, 'You do not have access to this workspace.')
    return null
  }
  if (projectId) {
    const project = await Project.findById(projectId).select('_id workspace').lean()
    if (!project || project.workspace.toString() !== workspaceId) {
      fail(response, 404, 'Project was not found in this workspace.')
      return null
    }
  }
  return { workspaceId, projectId, userId: request.auth!.userId }
}

export const authorizeAttachmentUpload: RequestHandler = async (request, response, next) => {
  try {
    const context = await getUploadContext(request, response)
    if (!context) return
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      fail(response, 503, 'File storage is not configured. Ask a workspace administrator to configure Cloudinary.')
      return
    }
    next()
  } catch {
    fail(response, 500, 'Unable to verify attachment access.')
  }
}

function hasPrefix(buffer: Buffer, values: number[]): boolean {
  return values.every((value, index) => buffer[index] === value)
}

function identifyContent(buffer: Buffer, extension: string): { mimeType: string; resourceType: 'image' | 'raw' } | null {
  const expectedMime = mimeByExtension[extension]
  if (!expectedMime) return null
  if (extension === '.jpg' || extension === '.jpeg') {
    return buffer.length >= 3 && hasPrefix(buffer, [0xff, 0xd8, 0xff]) ? { mimeType: expectedMime, resourceType: 'image' } : null
  }
  if (extension === '.png') {
    return buffer.length >= 8 && hasPrefix(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) ? { mimeType: expectedMime, resourceType: 'image' } : null
  }
  if (extension === '.gif') {
    const header = buffer.toString('ascii', 0, 6)
    return header === 'GIF87a' || header === 'GIF89a' ? { mimeType: expectedMime, resourceType: 'image' } : null
  }
  if (extension === '.webp') {
    return buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP'
      ? { mimeType: expectedMime, resourceType: 'image' } : null
  }
  if (extension === '.pdf') {
    return buffer.toString('ascii', 0, 5) === '%PDF-' ? { mimeType: expectedMime, resourceType: 'raw' } : null
  }
  if (extension === '.txt') {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
      const hasDisallowedControl = Array.from(text).some((character) => {
        const code = character.codePointAt(0) ?? 0
        return (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f
      })
      return !hasDisallowedControl ? { mimeType: expectedMime, resourceType: 'raw' } : null
    } catch {
      return null
    }
  }
  const isZip = buffer.length >= 4 && hasPrefix(buffer, [0x50, 0x4b, 0x03, 0x04])
  if (!isZip || !buffer.includes(Buffer.from('[Content_Types].xml'))) return null
  const officePath = extension === '.docx' ? 'word/document.xml' : extension === '.xlsx' ? 'xl/workbook.xml' : 'ppt/presentation.xml'
  return buffer.includes(Buffer.from(officePath)) ? { mimeType: expectedMime, resourceType: 'raw' } : null
}

function safeFileName(value: string): string | null {
  const fileName = path.posix.basename(value.replace(/\\/g, '/')).trim()
  const hasControlCharacter = Array.from(fileName).some((character) => {
    const code = character.codePointAt(0) ?? 0
    return code < 0x20 || code === 0x7f
  })
  if (!fileName || fileName.length > 255 || hasControlCharacter) return null
  return fileName
}

export const uploadConversationAttachment: RequestHandler = async (request, response) => {
  try {
    const context = await getUploadContext(request, response)
    if (!context) return
    const file = request.file
    if (!file) return fail(response, 400, 'Choose a file to upload.')
    if (file.size < 1 || file.size > maxFileBytes) return fail(response, 413, 'Files must be between 1 byte and 25 MB.')

    const fileName = safeFileName(file.originalname)
    if (!fileName) return fail(response, 400, 'The file name is invalid.')
    const extension = path.extname(fileName).toLowerCase()
    const detected = identifyContent(file.buffer, extension)
    if (!detected || file.mimetype.toLowerCase() !== detected.mimeType) {
      return fail(response, 400, 'This file type is not supported or its content does not match the file name.')
    }

    const stored = await uploadAttachment(file.buffer, {
      workspaceId: context.workspaceId,
      projectId: context.projectId,
      userId: context.userId,
      resourceType: detected.resourceType,
    })
    try {
      const deliveryUrl = createAttachmentDeliveryUrl(stored.publicId, stored.resourceType, stored.format)
      const pending = await AttachmentUpload.create({
        user: new Types.ObjectId(context.userId),
        workspace: new Types.ObjectId(context.workspaceId),
        ...(context.projectId ? { project: new Types.ObjectId(context.projectId) } : {}),
        publicId: stored.publicId,
        resourceType: stored.resourceType,
        format: stored.format,
        url: stored.url,
        fileName,
        mimeType: detected.mimeType,
        sizeBytes: file.size,
        status: 'pending',
        expiresAt: new Date(Date.now() + pendingUploadLifetimeMs),
      })
      return response.status(201).json({
        success: true,
        attachment: {
          id: pending._id.toString(),
          url: deliveryUrl,
          fileName,
          mimeType: detected.mimeType,
          sizeBytes: file.size,
        },
      })
    } catch (error) {
      await deleteStoredAttachment(stored.publicId, stored.resourceType).catch(() => undefined)
      throw error
    }
  } catch (error) {
    if (error instanceof AttachmentStorageConfigurationError) return fail(response, 503, 'File storage is not configured.')
    return fail(response, 500, 'Unable to upload this file. Please try again.')
  }
}

export const deletePendingAttachment: RequestHandler = async (request, response) => {
  const uploadId = routeId(request.params.attachmentId)
  if (!uploadId) return fail(response, 400, 'Attachment ID is invalid.')
  try {
    const context = await getUploadContext(request, response)
    if (!context) return
    const pending = await AttachmentUpload.findOne({
      _id: uploadId,
      user: context.userId,
      workspace: context.workspaceId,
      ...(context.projectId ? { project: context.projectId } : { project: { $exists: false } }),
      status: 'pending',
    })
    if (!pending) return fail(response, 404, 'Pending attachment was not found.')
    await deleteStoredAttachment(pending.publicId, pending.resourceType)
    await pending.deleteOne()
    return response.status(200).json({ success: true, message: 'Attachment removed.' })
  } catch (error) {
    if (error instanceof AttachmentStorageConfigurationError) return fail(response, 503, 'File storage is not configured.')
    return fail(response, 500, 'Unable to remove this attachment.')
  }
}
