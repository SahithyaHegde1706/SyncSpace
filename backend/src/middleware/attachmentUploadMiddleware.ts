import multer from 'multer'
import type { RequestHandler } from 'express'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
})

export const parseAttachmentUpload: RequestHandler = (request, response, next) => {
  upload.single('file')(request, response, (error: unknown) => {
    if (!error) {
      next()
      return
    }
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
      response.status(413).json({ success: false, message: 'Files cannot exceed 25 MB.' })
      return
    }
    if (error instanceof multer.MulterError) {
      response.status(400).json({ success: false, message: 'Provide one file using the file field.' })
      return
    }
    response.status(400).json({ success: false, message: 'The uploaded file could not be processed.' })
  })
}
