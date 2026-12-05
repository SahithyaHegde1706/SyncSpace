import { useCallback, useEffect, useState } from 'react'
import { ApiError, generateProjectProgressReport, getProjectProgressReports, type ProjectProgressReportRecord, type ProjectReportMetrics } from '../lib/api'

interface ProjectAIReportProps { workspaceId: string; projectId: string }

function messageFor(error: unknown) {
  return error instanceof ApiError ? error.message : 'The report could not be loaded. Check your connection and try again.'
}

export function ProjectAIReport({ workspaceId, projectId }: ProjectAIReportProps) {
  const [reports, setReports] = useState<ProjectProgressReportRecord[]>([])
  const [currentMetrics, setCurrentMetrics] = useState<ProjectReportMetrics | null>(null)
  const [currentSnapshotAt, setCurrentSnapshotAt] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isGenerating, setIsGenerating] = useState(false)
  const [error, setError] = useState('')
  const selected = reports.find((report) => report.id === selectedId) ?? reports[0] ?? null

  const loadReports = useCallback(async (signal: AbortSignal) => {
    try {
      const result = await getProjectProgressReports(workspaceId, projectId, signal)
      if (signal.aborted) return
      setCurrentMetrics(result.currentMetrics)
      setCurrentSnapshotAt(result.currentSnapshotAt)
      setReports(result.reports)
      setSelectedId((current) => result.reports.some((report) => report.id === current) ? current : result.reports[0]?.id ?? '')
      setError('')
    } catch (caught) {
      if (!signal.aborted) setError(messageFor(caught))
    } finally {
      if (!signal.aborted) setIsLoading(false)
    }
  }, [workspaceId, projectId])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { void loadReports(controller.signal) }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [loadReports])

  const generate = async () => {
    if (isGenerating) return
    setIsGenerating(true)
    setError('')
    try {
      const result = await generateProjectProgressReport(workspaceId, projectId)
      setCurrentMetrics(result.report.metrics)
      setCurrentSnapshotAt(result.report.snapshotAt)
      setReports((current) => [result.report, ...current.filter((report) => report.id !== result.report.id)].slice(0, 10))
      setSelectedId(result.report.id)
    } catch (caught) {
      setError(messageFor(caught))
    } finally {
      setIsGenerating(false)
    }
  }

  return <section className="rounded-[1.8rem] border border-[#e1e7dc] bg-[#fffefa] p-5 shadow-[0_16px_48px_rgba(35,55,39,0.045)] sm:p-8" aria-labelledby="project-ai-report-heading">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[#66806b]">SyncSpace AI · Project insights</p>
        <h2 id="project-ai-report-heading" className="mt-1 text-xl font-semibold tracking-tight text-[#26382d]">Progress report</h2>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-[#7b897c]">Database counts are shown as facts. Risks and priorities are AI interpretations based on the report snapshot.</p>
      </div>
      <button type="button" onClick={() => { void generate() }} disabled={isGenerating} className="rounded-full bg-[#005b32] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#004928] disabled:cursor-wait disabled:bg-[#91a896]">{isGenerating ? 'Generating…' : selected ? 'Regenerate report' : 'Generate report'}</button>
    </div>

    {error && <div role="alert" className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-4 py-3 text-xs text-[#943d34]"><span>{error}</span><button type="button" onClick={() => { setIsLoading(true); const controller = new AbortController(); void loadReports(controller.signal) }} className="rounded-full border border-[#e8c4bf] px-3 py-1.5 font-semibold">Retry</button></div>}
    {currentMetrics && <div className="mt-6"><div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">Current project metrics · database facts</h3>{currentSnapshotAt && <span className="text-[10px] text-[#99a297]">As of {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(currentSnapshotAt))}</span>}</div><div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <Metric label="Completion" value={`${currentMetrics.completionPercentage}%`} />
      <Metric label="Completed" value={`${currentMetrics.completedTasks} / ${currentMetrics.totalTasks}`} />
      <Metric label="In progress" value={currentMetrics.inProgressTasks} />
      <Metric label="Pending" value={currentMetrics.pendingTasks} />
      <Metric label="Overdue" value={currentMetrics.overdueTasks} warn={currentMetrics.overdueTasks > 0} />
      <Metric label="Unassigned" value={currentMetrics.unassignedTasks} />
    </div></div>}
    {isLoading ? <div className="mt-8 flex items-center justify-center gap-2 py-10 text-xs text-[#718073]" role="status"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" />Loading report history…</div>
      : !selected ? <div className="mt-6 rounded-2xl border border-dashed border-[#dfe6dc] bg-[#fafbf7] px-5 py-10 text-center"><p className="text-sm font-semibold text-[#405646]">No progress reports yet</p><p className="mt-1 text-xs text-[#839083]">Generate a report to review this project’s task progress and potential next steps.</p></div>
        : <div className="mt-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf0e9] pb-4">
            <div><p className="text-[10px] font-semibold uppercase tracking-wide text-[#879386]">Generated</p><p className="mt-1 text-xs font-medium text-[#405646]">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(selected.generatedAt))}</p></div>
            {selected.stale && <span className="rounded-full bg-[#fff0da] px-3 py-1.5 text-[10px] font-semibold text-[#8a651d]" role="status">Outdated · project tasks have changed</span>}
            {reports.length > 1 && <label className="flex items-center gap-2 text-[10px] font-semibold text-[#6f7f70]">Report history<select value={selected.id} onChange={(event) => setSelectedId(event.target.value)} className="max-w-[220px] rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs font-medium text-[#405646]">{reports.map((report) => <option key={report.id} value={report.id}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(report.generatedAt))}{report.stale ? ' · outdated' : ''}</option>)}</select></label>}
          </div>
          <div className="rounded-2xl bg-[#f5f7f1] p-4 sm:p-5"><h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">Executive summary</h3><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#35463a]">{selected.report.executiveSummary}</p><p className="mt-3 border-t border-[#e5eae0] pt-3 text-xs leading-5 text-[#637565]"><span className="font-semibold text-[#405646]">Progress interpretation: </span>{selected.report.overallProgress}</p></div>
          <div className="grid gap-3 md:grid-cols-2">
            <FindingSection title="Completed work" items={selected.report.completedWork} />
            <FindingSection title="Work in progress" items={selected.report.workInProgress} />
            <FindingSection title="Pending work" items={selected.report.pendingWork} />
            <FindingSection title="Risks and blockers" items={selected.report.risksAndBlockers} interpretation />
            <FindingSection title="Upcoming deadlines" items={selected.report.upcomingDeadlines} />
            <FindingSection title="Recommended next priorities" items={selected.report.recommendedPriorities} interpretation />
          </div>
          <p className="text-[10px] leading-4 text-[#99a297]">Metrics are factual counts captured at {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(selected.snapshotAt))}. AI findings are interpretations and do not change project tasks.</p>
        </div>}
  </section>
}

function Metric({ label, value, warn = false }: { label: string; value: string | number; warn?: boolean }) {
  return <div className={`rounded-xl border px-3 py-3 ${warn ? 'border-[#f0dfbd] bg-[#fffaf0]' : 'border-[#edf0e9] bg-[#fafbf7]'}`}><p className="text-[9px] font-semibold uppercase tracking-wide text-[#879386]">{label}</p><p className={`mt-1 text-lg font-semibold ${warn ? 'text-[#8a651d]' : 'text-[#35463a]'}`}>{value}</p></div>
}

function FindingSection({ title, items, interpretation = false }: { title: string; items: Array<{ text: string; taskIds: string[] }>; interpretation?: boolean }) {
  return <section className="rounded-xl border border-[#e7ece3] bg-white/80 p-4"><div className="flex items-center justify-between gap-2"><h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">{title}</h3>{interpretation && <span className="text-[9px] text-[#95a091]">AI suggestion</span>}</div>{items.length ? <ul className="mt-2 space-y-2">{items.map((item, index) => <li key={`${index}-${item.text}`} className="text-xs leading-5 text-[#435548]">{item.text}{item.taskIds.length > 0 && <span className="ml-1 text-[10px] text-[#889587]">{item.taskIds.map((id) => `#${id.slice(-6)}`).join(', ')}</span>}</li>)}</ul> : <p className="mt-2 text-xs text-[#899488]">No items identified in this snapshot.</p>}</section>
}
