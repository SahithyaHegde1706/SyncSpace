import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ApiError,
  createWorkspace,
  getWorkspaceProjects,
  getWorkspaces,
  type ProjectSummary,
  type WorkspaceCreateInput,
  type WorkspaceSummary,
} from '../lib/api'
import { useAuth } from '../contexts/useAuth'
import { WorkspaceLayout } from './WorkspaceLayout'
import { useRealtime } from '../contexts/useRealtime'

interface DashboardPageProps {
  onLogout: () => void
  onNavigate: (path: string) => void
}

interface RecentProject {
  project: ProjectSummary
  workspace: WorkspaceSummary
}

function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Please try again.'
}

function formatDate(value: string | null) {
  if (!value) return 'No date set'
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value))
}

function statusClass(status: ProjectSummary['status']) {
  if (status === 'active') return 'bg-[#e8f4e9] text-[#28633a]'
  if (status === 'completed') return 'bg-[#edf0ea] text-[#657266]'
  if (status === 'on-hold') return 'bg-[#fbf0d9] text-[#8a651d]'
  return 'bg-[#eaf0f4] text-[#536c82]'
}

export function DashboardPage({ onLogout, onNavigate }: DashboardPageProps) {
  const { user, logout } = useAuth()
  const { socket, isConnected } = useRealtime()
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([])
  const [projects, setProjects] = useState<RecentProject[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isCreating, setIsCreating] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [workspaceName, setWorkspaceName] = useState('')
  const [description, setDescription] = useState('')
  const [visibility, setVisibility] = useState<'private' | 'public'>('private')
  const [error, setError] = useState('')
  const [projectError, setProjectError] = useState('')
  const [formError, setFormError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const workspaceIdsKey = useMemo(() => workspaces.map((workspace) => workspace.id).join(','), [workspaces])

  const handleError = useCallback((caught: unknown) => {
    if (caught instanceof ApiError && caught.status === 401) {
      logout()
      onNavigate('/login')
      return
    }
    setError(errorMessage(caught))
  }, [logout, onNavigate])

  const loadDashboard = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await getWorkspaces(signal)
      if (signal.aborted) return
      setWorkspaces(response.workspaces)
      const projectResults = await Promise.all(response.workspaces.map(async (workspace) => {
        try {
          const result = await getWorkspaceProjects(workspace.id, signal)
          return result.projects.map((project) => ({ project, workspace }))
        } catch (caught) {
          if (signal.aborted) return []
          setProjectError(errorMessage(caught))
          return []
        }
      }))
      if (signal.aborted) return
      setProjects(projectResults.flat().sort((a, b) => Date.parse(b.project.updatedAt) - Date.parse(a.project.updatedAt)))
    } catch (caught) {
      if (!signal.aborted) handleError(caught)
    } finally {
      if (!signal.aborted) setIsLoading(false)
    }
  }, [handleError])

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => { void loadDashboard(controller.signal) }, 0)
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [loadDashboard])

  useEffect(() => {
    if (!socket) return
    const workspaceIds = workspaceIdsKey ? workspaceIdsKey.split(',') : []
    const refresh = () => {
      const controller = new AbortController()
      void loadDashboard(controller.signal)
    }
    const memberAdded = (payload: { userId: string }) => { if (payload.userId === user?.id) refresh() }
    workspaceIds.forEach((workspaceId) => socket.emit('workspace:join', { workspaceId }))
    socket.on('workspace:created', refresh)
    socket.on('workspace:memberAdded', memberAdded)
    socket.on('project:created', refresh)
    socket.on('project:updated', refresh)
    socket.on('project:deleted', refresh)
    socket.on('workspace:accessRevoked', refresh)
    return () => {
      workspaceIds.forEach((workspaceId) => socket.emit('workspace:leave', { workspaceId }))
      socket.off('workspace:created', refresh)
      socket.off('project:created', refresh)
      socket.off('project:updated', refresh)
      socket.off('project:deleted', refresh)
      socket.off('workspace:accessRevoked', refresh)
      socket.off('workspace:memberAdded', memberAdded)
    }
  }, [socket, isConnected, workspaceIdsKey, loadDashboard, user?.id])

  const recentProjects = useMemo(() => projects.slice(0, 5), [projects])

  const resetWorkspaceForm = () => {
    setWorkspaceName('')
    setDescription('')
    setVisibility('private')
    setFormError('')
  }

  const handleCreateWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const name = workspaceName.trim()
    if (!name || name.length > 100) {
      setFormError('Workspace name must be between 1 and 100 characters.')
      return
    }
    if (description.trim().length > 1000) {
      setFormError('Description must be 1000 characters or fewer.')
      return
    }
    setIsSaving(true)
    setFormError('')
    try {
      const input: WorkspaceCreateInput = {
        name,
        ...(description.trim() ? { description: description.trim() } : {}),
        visibility,
      }
      const response = await createWorkspace(input)
      const created: WorkspaceSummary = {
        ...response.workspace,
        owner: user ? { ...user, avatar: user.avatar, bio: user.bio } : null,
        members: response.workspace.members.map((member) => ({
          ...member,
          user: user ? { ...user, avatar: user.avatar, bio: user.bio } : null,
        })),
      }
      setWorkspaces((current) => [created, ...current])
      setIsCreating(false)
      resetWorkspaceForm()
      setSuccessMessage(response.message)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        logout()
        onNavigate('/login')
      } else setFormError(errorMessage(caught))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <WorkspaceLayout activePath="/dashboard" onLogout={onLogout} onNavigate={onNavigate} workspaces={workspaces}>
      <div className="space-y-9">
        <section className="relative overflow-hidden rounded-[1.8rem] border border-[#e1e7dc] bg-[#fffefa] px-6 py-8 shadow-[0_16px_48px_rgba(35,55,39,0.045)] sm:px-9 sm:py-10">
          <div className="pointer-events-none absolute -right-12 -top-20 h-64 w-64 rounded-full bg-[#edf3e9] blur-2xl" />
          <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.16em] text-[#61806a] uppercase">Your workspace</p>
              <h1 className="font-display mt-3 text-3xl font-semibold tracking-[-0.04em] text-[#17251d] sm:text-[2.55rem]">
                Good to see you, {user?.name.split(' ')[0] ?? 'there'}.
              </h1>
              <p className="mt-3 max-w-xl text-sm leading-6 text-[#718073] sm:text-base">
                A calmer place to bring your team, projects, and ideas together.
              </p>
            </div>
            <button
              type="button"
              onClick={() => { setSuccessMessage(''); setIsCreating(true) }}
              className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#005b32] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#004928] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]"
            >
              <span className="text-lg leading-none" aria-hidden="true">+</span> Create workspace
            </button>
          </div>
        </section>

        {successMessage && (
          <p role="status" className="rounded-xl border border-[#cfe0cf] bg-[#f1f7ef] px-4 py-3 text-sm text-[#285d38]">
            {successMessage} <button type="button" className="ml-2 font-semibold underline underline-offset-2" onClick={() => setSuccessMessage('')}>Dismiss</button>
          </p>
        )}

        {error && (
          <div role="alert" className="flex flex-col gap-3 rounded-2xl border border-[#efd4d0] bg-[#fff7f5] p-4 text-sm text-[#943d34] sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => { setIsLoading(true); setError(''); setProjectError(''); const controller = new AbortController(); void loadDashboard(controller.signal) }} className="font-semibold underline underline-offset-2">Try again</button>
          </div>
        )}

        <section aria-labelledby="workspaces-heading">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold tracking-[0.16em] text-[#8a988a] uppercase">Team spaces</p>
              <h2 id="workspaces-heading" className="font-display mt-1 text-xl font-semibold tracking-[-0.025em]">Your workspaces</h2>
            </div>
            <span className="text-xs text-[#849084]">{workspaces.length} {workspaces.length === 1 ? 'workspace' : 'workspaces'}</span>
          </div>
          {isLoading ? (
            <div className="flex min-h-40 items-center justify-center rounded-2xl border border-[#e1e7dc] bg-[#fffefa] text-sm text-[#718073]" role="status">
              <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" /> Loading your workspaces...
            </div>
          ) : workspaces.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#cbd8c9] bg-[#fffefa]/70 px-6 py-9 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eaf0e7] text-2xl text-[#005b32]" aria-hidden="true">⌂</div>
              <h3 className="mt-4 text-base font-semibold text-[#26382d]">Start with a shared space</h3>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#7a887b]">Create a workspace for a team, a client, or a project you want to move forward.</p>
              <button type="button" onClick={() => setIsCreating(true)} className="mt-5 rounded-full border border-[#b8cbb9] bg-white px-4 py-2 text-sm font-semibold text-[#005b32] transition hover:bg-[#f4f7f1]">Create your first workspace</button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {workspaces.map((workspace) => (
                <button key={workspace.id} type="button" onClick={() => onNavigate(`/workspaces/${workspace.id}`)} className="group rounded-2xl border border-[#e1e7dc] bg-[#fffefa] p-5 text-left shadow-[0_8px_28px_rgba(35,55,39,0.025)] transition hover:-translate-y-0.5 hover:border-[#c4d5c4] hover:shadow-[0_14px_34px_rgba(35,55,39,0.07)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eaf0e7] text-sm font-bold tracking-wide text-[#416e4b]">{workspace.name.slice(0, 2).toUpperCase()}</span>
                    <span className="rounded-full border border-[#e5e9e1] bg-[#fafaf6] px-2.5 py-1 text-[10px] font-medium capitalize text-[#748174]">{workspace.visibility}</span>
                  </div>
                  <h3 className="mt-4 truncate font-display text-lg font-semibold tracking-[-0.02em] group-hover:text-[#005b32]">{workspace.name}</h3>
                  <p className="mt-1.5 line-clamp-2 min-h-10 text-sm leading-5 text-[#768477]">{workspace.description || 'A shared space for your team and projects.'}</p>
                  <div className="mt-5 flex items-center justify-between border-t border-[#edf0e9] pt-3 text-xs text-[#899488]">
                    <span>{workspace.members.length} {workspace.members.length === 1 ? 'member' : 'members'}</span>
                    <span className="font-semibold text-[#56735c] group-hover:text-[#005b32]">Open space <span aria-hidden="true">→</span></span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="recent-projects-heading">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <p className="text-[10px] font-semibold tracking-[0.16em] text-[#8a988a] uppercase">Pick up where you left off</p>
              <h2 id="recent-projects-heading" className="font-display mt-1 text-xl font-semibold tracking-[-0.025em]">Recent projects</h2>
            </div>
            <span className="text-xs text-[#849084]">Across your workspaces</span>
          </div>
          {projectError && <p role="alert" className="mb-3 rounded-xl border border-[#f0dfbd] bg-[#fffaf0] px-4 py-3 text-sm text-[#84621e]">{projectError}</p>}
          {isLoading ? (
            <div className="h-28 animate-pulse rounded-2xl border border-[#e1e7dc] bg-[#f0f1e9]" />
          ) : recentProjects.length === 0 ? (
            <div className="rounded-2xl border border-[#e1e7dc] bg-[#fffefa] px-5 py-6 text-sm text-[#7b887b]">
              {workspaces.length === 0 ? 'Projects will appear here after you create a workspace.' : 'No projects yet. Open a workspace to create your first project.'}
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-[#e1e7dc] bg-[#fffefa]">
              {recentProjects.map(({ project, workspace }, index) => (
                <button key={project.id} type="button" onClick={() => onNavigate(`/projects/${project.id}`)} className={`flex w-full flex-col gap-3 px-5 py-4 text-left transition hover:bg-[#fafbf7] sm:flex-row sm:items-center sm:justify-between ${index > 0 ? 'border-t border-[#edf0e9]' : ''}`}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eff3eb] text-[#55765b]" aria-hidden="true">▦</span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-[#2b3b30]">{project.name}</span>
                      <span className="mt-0.5 block truncate text-xs text-[#899488]">{workspace.name}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-3 pl-12 sm:pl-0">
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize ${statusClass(project.status)}`}>{project.status.replace('-', ' ')}</span>
                    <span className="text-xs capitalize text-[#788579]">{project.priority} priority</span>
                    <span className="hidden text-xs text-[#929c91] md:inline">Updated {formatDate(project.updatedAt)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {isCreating && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#17251d]/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) setIsCreating(false) }}>
          <section role="dialog" aria-modal="true" aria-labelledby="create-workspace-heading" className="w-full max-w-lg rounded-t-[1.75rem] border border-[#e2e8df] bg-[#fffefa] p-6 shadow-2xl sm:rounded-[1.75rem] sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.15em] text-[#65836a] uppercase">New team space</p>
                <h2 id="create-workspace-heading" className="font-display mt-1 text-2xl font-semibold tracking-[-0.035em]">Create a workspace</h2>
                <p className="mt-2 text-sm text-[#7b887b]">Give your team a home for shared work.</p>
              </div>
              <button type="button" disabled={isSaving} onClick={() => setIsCreating(false)} className="rounded-full p-2 text-lg leading-none text-[#819082] hover:bg-[#f0f2eb] disabled:opacity-50" aria-label="Close">×</button>
            </div>
            <form onSubmit={handleCreateWorkspace} className="mt-6 space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="workspace-name" className="text-sm font-medium text-[#2b3b30]">Workspace name</label>
                <input id="workspace-name" value={workspaceName} onChange={(event) => setWorkspaceName(event.target.value)} maxLength={100} autoFocus className="h-11 w-full rounded-xl border border-[#dfe5dc] bg-white px-3.5 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10" placeholder="Studio North" />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="workspace-description" className="text-sm font-medium text-[#2b3b30]">Description <span className="font-normal text-[#98a297]">(optional)</span></label>
                <textarea id="workspace-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={1000} rows={3} className="w-full resize-y rounded-xl border border-[#dfe5dc] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10" placeholder="What will your team work on?" />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="workspace-visibility" className="text-sm font-medium text-[#2b3b30]">Visibility</label>
                <select id="workspace-visibility" value={visibility} onChange={(event) => setVisibility(event.target.value as 'private' | 'public')} className="h-11 w-full rounded-xl border border-[#dfe5dc] bg-white px-3.5 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10">
                  <option value="private">Private — invited members only</option>
                  <option value="public">Public — visible to everyone</option>
                </select>
              </div>
              {formError && <p role="alert" className="rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-3.5 py-3 text-sm text-[#943d34]">{formError}</p>}
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <button type="button" disabled={isSaving} onClick={() => { setIsCreating(false); resetWorkspaceForm() }} className="h-11 rounded-full border border-[#d7dfd4] bg-white px-5 text-sm font-medium text-[#526255] hover:bg-[#f8f9f5] disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={isSaving} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#005b32] px-5 text-sm font-semibold text-white hover:bg-[#004928] disabled:cursor-wait disabled:opacity-60">
                  {isSaving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
                  {isSaving ? 'Creating...' : 'Create workspace'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </WorkspaceLayout>
  )
}
