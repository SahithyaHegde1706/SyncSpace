import { model, Schema, Types } from 'mongoose'

export interface ProjectAIReportFields {
  workspace: Types.ObjectId
  project: Types.ObjectId
  generatedBy: Types.ObjectId
  generatedAt: Date
  snapshotAt: Date
  metrics: Record<string, unknown>
  report: Record<string, unknown>
}

const projectAIReportSchema = new Schema<ProjectAIReportFields>({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true, index: true },
  project: { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  generatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  generatedAt: { type: Date, required: true },
  snapshotAt: { type: Date, required: true },
  metrics: { type: Schema.Types.Mixed, required: true },
  report: { type: Schema.Types.Mixed, required: true },
}, { versionKey: false })

projectAIReportSchema.index({ workspace:  1, project: 1, generatedAt: -1 })

const ProjectAIReport = model<ProjectAIReportFields>('ProjectAIReport', projectAIReportSchema)

export default ProjectAIReport
