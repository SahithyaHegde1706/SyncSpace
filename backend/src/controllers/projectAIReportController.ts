import type { RequestHandler } from 'express'
import mongoose from 'mongoose'
import Task from '../models/Task.js'
import ProjectAIReport from '../models/ProjectAIReport.js'
import { AIServiceError, sendAIError, sendAIHttpError } from '../ai/aiErrors.js'
import { buildProjectAnalytics } from '../services/projectAnalytics.js'
import { generateProjectProgressReport } from '../services/projectProgressReport.js'
import { authorizeProjectReportAccess } from '../services/projectReportAccess.js'

const historyLimit = 10

function fail(response: Parameters<RequestHandler>[1], status: number, message: string) {
  sendAIHttpError(response, status, message)
}

async function authorize(request: Parameters<RequestHandler>[0], response: Parameters<RequestHandler>[1]) {
  const access = await authorizeProjectReportAccess(request.params.workspaceId, request.params.projectId, request.auth?.userId)
  if (!access.ok) { fail(response, access.status, access.message); return null }
  return access
}

async function reportIsStale(projectId: string, snapshotAt: Date, projectUpdatedAt: Date, expectedTaskCount: number): Promise<boolean> {
  if (projectUpdatedAt > snapshotAt) return true
  const [latest] = await Task.aggregate([
    { $match: { project: new mongoose.Types.ObjectId(projectId) } },
    { $group: { _id: null, updatedAt: { $max: '$updatedAt' }, count: { $sum: 1 } } },
  ])
  return (latest?.count ?? 0) !== expectedTaskCount || (latest?.updatedAt instanceof Date && latest.updatedAt > snapshotAt)
}

function publicReport(report: { _id: unknown; generatedBy: unknown; generatedAt: Date; snapshotAt: Date; metrics: Record<string, unknown>; report: Record<string, unknown> }, stale: boolean) {
  return { id: String(report._id), generatedBy: String(report.generatedBy), generatedAt: report.generatedAt, snapshotAt: report.snapshotAt, metrics: report.metrics, report: report.report, stale }
}

export const listProjectAIReports: RequestHandler = async (request, response) => {
  try {
    const authorized = await authorize(request, response)
    if (!authorized) return
    const { workspace, project } = authorized
    const [reports, currentSnapshot] = await Promise.all([
      ProjectAIReport.find({ workspace: workspace._id, project: project._id }).sort({ generatedAt: -1, _id: -1 }).limit(historyLimit).lean(),
      buildProjectAnalytics(project),
    ])
    const history = await Promise.all(reports.map(async (report) => publicReport(
      report,
      await reportIsStale(project._id.toString(), report.snapshotAt, project.updatedAt, Number(report.metrics.totalTasks ?? 0)),
    )))
    response.status(200).json({ success: true, currentMetrics: currentSnapshot.metrics, currentSnapshotAt: currentSnapshot.snapshotAt, reports: history })
  } catch {
    fail(response, 500, 'Project reports could not be loaded. Please try again.')
  }
}

export const generateProjectAIReport: RequestHandler = async (request, response) => {
  try {
    if (request.body !== undefined && (typeof request.body !== 'object' || request.body === null || Array.isArray(request.body) || Object.keys(request.body).length > 0)) {
      fail(response, 400, 'This endpoint does not accept report instructions or additional input.')
      return
    }
    const authorized = await authorize(request, response)
    if (!authorized) return
    const { workspace, project, userId } = authorized
    const snapshot = await buildProjectAnalytics(project)
    const generated = await generateProjectProgressReport(snapshot, undefined, { userId, workspaceId: workspace.id, feature: 'project-progress-report' })
    const generatedAt = new Date()
    const saved = await ProjectAIReport.create({
      workspace: workspace._id,
      project: project._id,
      generatedBy: userId,
      generatedAt,
      snapshotAt: snapshot.snapshotAt,
      metrics: JSON.parse(JSON.stringify(snapshot.metrics)) as Record<string, unknown>,
      report: JSON.parse(JSON.stringify(generated.report)) as Record<string, unknown>,
    })
    const oldReports = await ProjectAIReport.find({ workspace: workspace._id, project: project._id }).sort({ generatedAt: -1, _id: -1 }).skip(historyLimit).select('_id').lean()
    if (oldReports.length) await ProjectAIReport.deleteMany({ _id: { $in: oldReports.map((report) => report._id) }, workspace: workspace._id, project: project._id })
    response.status(201).json({ success: true, report: publicReport(saved.toObject(), false), model: generated.model, ...(generated.usage ? { usage: generated.usage } : {}) })
  } catch (error) {
    if (error instanceof AIServiceError) {
      sendAIError(response, error)
      return
    }
    fail(response, 500, 'A project report could not be generated. Please try again.')
  }
}
