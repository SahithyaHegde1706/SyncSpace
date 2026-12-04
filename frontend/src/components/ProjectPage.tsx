import { useCallback, useEffect, useState } from 'react'
import {
  ApiError,
  getProject,
  getWorkspace,
  type ProjectSummary,
  type WorkspaceSummary,
} from '../lib/api'
import { useAuth } from '../contexts/useAuth'
import { WorkspaceLayout } from './WorkspaceLayout'

interface ProjectPageProps {
  projectId: string
  onLogout: () => void
  onNavigate: (path: string) => void
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Please try again.'
}

function formatDate(value: string | null) {
  if (!value) return 'Not set'
  return new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(value))
}

function statusClass(status: ProjectSummary['status']) {
  if (status === 'active') return 'bg-[#e8f4e9] text-[#28633a]'
  if (status === 'completed') return 'bg-[#edf0ea] text-[#657266]'
  if (status === 'on-hold') return 'bg-[#fbf0d9] text-[#8a651d]'
  return 'bg-[#eaf0f4] text-[#536c82]'
}

export function ProjectPage({ projectId, onLogout, onNavigate }: ProjectPageProps) {
  const { logout } = useAuth()
  const [project, setProject] = useState<ProjectSummary | null>(null)
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  const handleError = useCallback((caught: unknown) => {
    if (caught instanceof ApiError && caught.status === 401) {
      logout()
      onNavigate('/login')
      return
    }
    setError(errorMessage(caught))
  }, [logout, onNavigate])

  const loadProject = useCallback(async (signal: AbortSignal) => {
    try {
      const projectResponse = await getProject(projectId, signal)
      if (signal.aborted) return
      const workspaceResponse = await getWorkspace(projectResponse.project.workspace, signal)
      if (signal.aborted) return
      setProject(projectResponse.project)
      setWorkspace(workspaceResponse.workspace)
    } catch (caught) {
      if (!signal.aborted) handleError(caught)
    } finally {
      if (!signal.aborted) setIsLoading(false)
    }
  }, [projectId, handleError])

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => { void loadProject(controller.signal) }, 0)
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [loadProject])

  return (
    <WorkspaceLayout activePath={workspace ? `/workspaces/${workspace.id}` : ''} onLogout={onLogout} onNavigate={onNavigate} workspaces={workspace ? [workspace] : []}>
      {isLoading ? (
        <div className="flex min-h-[55vh] items-center justify-center text-sm text-[#718073]" role="status">
          <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" /> Loading project...
        </div>
      ) : error ? (
        <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-[#efd4d0] bg-[#fffefa] p-7 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#fff0ed] text-lg text-[#943d34]" aria-hidden="true">!</div>
          <h1 className="mt-4 text-lg font-semibold text-[#26382d]">Project unavailable</h1>
          <p role="alert" className="mt-2 text-sm leading-6 text-[#8b716d]">{error}</p>
          <div className="mt-5 flex justify-center gap-2">
            <button type="button" onClick={() => onNavigate('/dashboard')} className="rounded-full border border-[#d7dfd4] px-4 py-2 text-sm font-medium text-[#526255]">Back to overview</button>
            <button type="button" onClick={() => { setIsLoading(true); setError(''); const controller = new AbortController(); void loadProject(controller.signal) }} className="rounded-full bg-[#005b32] px-4 py-2 text-sm font-semibold text-white">Try again</button>
          </div>
        </div>
      ) : project && workspace ? (
        <div className="space-y-8">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#899488]">
            <button type="button" onClick={() => onNavigate('/dashboard')} className="hover:text-[#005b32]">Overview</button>
            <span aria-hidden="true">/</span>
            <button type="button" onClick={() => onNavigate(`/workspaces/${workspace.id}`)} className="max-w-[180px] truncate hover:text-[#005b32]">{workspace.name}</button>
            <span aria-hidden="true">/</span><span className="font-medium text-[#58705c]">{project.name}</span>
          </div>

          <section className="rounded-[1.8rem] border border-[#e1e7dc] bg-[#fffefa] p-6 shadow-[0_16px_48px_rgba(35,55,39,0.045)] sm:p-9">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#eff3eb] px-2.5 py-1 text-[10px] font-semibold tracking-wide text-[#58765d] uppercase">{workspace.name}</span>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize ${statusClass(project.status)}`}>{project.status.replace('-', ' ')}</span>
            </div>
            <h1 className="font-display mt-4 break-words text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">{project.name}</h1>
            <p className="mt-3 max-w-3xl text-sm leading-6 text-[#768477] sm:text-base">{project.description || 'No description has been added to this project yet.'}</p>
            <div className="mt-8 grid gap-3 border-t border-[#edf0e9] pt-5 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl bg-[#fafbf7] px-4 py-3">
                <p className="text-[10px] font-semibold tracking-[0.12em] text-[#929c91] uppercase">Priority</p>
                <p className="mt-1 text-sm font-semibold capitalize text-[#36483a]">{project.priority}</p>
              </div>
              <div className="rounded-xl bg-[#fafbf7] px-4 py-3">
                <p className="text-[10px] font-semibold tracking-[0.12em] text-[#929c91] uppercase">Start date</p>
                <p className="mt-1 text-sm font-semibold text-[#36483a]">{formatDate(project.startDate)}</p>
              </div>
              <div className="rounded-xl bg-[#fafbf7] px-4 py-3">
                <p className="text-[10px] font-semibold tracking-[0.12em] text-[#929c91] uppercase">Due date</p>
                <p className="mt-1 text-sm font-semibold text-[#36483a]">{formatDate(project.dueDate)}</p>
              </div>
              <button type="button" onClick={() => onNavigate(`/workspaces/${workspace.id}`)} className="rounded-xl bg-[#fafbf7] px-4 py-3 text-left transition hover:bg-[#f1f5ee]">
                <p className="text-[10px] font-semibold tracking-[0.12em] text-[#929c91] uppercase">Workspace</p>
                <p className="mt-1 truncate text-sm font-semibold text-[#005b32]">{workspace.name} <span aria-hidden="true">→</span></p>
              </button>
            </div>
          </section>

          <section className="rounded-[1.6rem] border border-dashed border-[#cbd8c9] bg-[#fffefa]/75 p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.16em] text-[#8a988a] uppercase">Next up</p>
                <h2 className="font-display mt-1 text-xl font-semibold tracking-[-0.025em]">Tasks</h2>
                <p className="mt-2 max-w-xl text-sm leading-6 text-[#7b887b]">Task planning for this project will live here. Your workspace and project details are ready for the team.</p>
              </div>
              <span className="rounded-full border border-[#e2e8df] bg-white px-3 py-1.5 text-[10px] font-semibold tracking-wide text-[#829082] uppercase">Coming soon</span>
            </div>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {['Plan the next step', 'Assign an owner', 'Track progress'].map((item, index) => (
                <div key={item} className="flex items-center gap-3 rounded-xl bg-[#f7f8f2] px-4 py-3 text-sm text-[#879287]">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#d8e1d5] text-[10px] text-[#749078]">{index + 1}</span>{item}
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}
    </WorkspaceLayout>
  )
}
