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
import { TaskBoard } from './TaskBoard'
import { ChatPanel } from './ChatPanel'
import { ProjectAIReport } from './ProjectAIReport'
import { useWorkspaceRoom } from '../realtime/useRooms'
import { useConversationUnreadCounts } from '../realtime/useConversationUnreadCounts'

interface ProjectPageProps {
  projectId: string
  openConversation?: boolean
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

export function ProjectPage({ projectId, openConversation = false, onLogout, onNavigate }: ProjectPageProps) {
  const { logout, user } = useAuth()
  const [project, setProject] = useState<ProjectSummary | null>(null)
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([])
  const [showConversation, setShowConversation] = useState(openConversation)
  const [showAIReport, setShowAIReport] = useState(false)
  const { socket } = useWorkspaceRoom(workspace?.id)
  const { countFor, setCountFor } = useConversationUnreadCounts()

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

  useEffect(() => {
    if (!socket || !workspace) return
    const refreshProject = (payload: { workspaceId?: string }) => {
      if (payload.workspaceId !== workspace.id) return
      const controller = new AbortController()
      void loadProject(controller.signal)
    }
    const memberRemoved = (payload: { workspaceId?: string; userId?: string }) => {
      if (payload.workspaceId !== workspace.id) return
      if (payload.userId === user?.id) onNavigate('/dashboard')
      else refreshProject(payload)
    }
    const accessRevoked = (payload: { workspaceId?: string }) => { if (payload.workspaceId === workspace.id) onNavigate('/dashboard') }
    const projectUpdated = (payload: { workspaceId?: string; project?: ProjectSummary }) => {
      if (payload.workspaceId === workspace.id && payload.project?.id === projectId) {
        setProject(payload.project)
      }
    }
    const projectDeleted = (payload: { workspaceId?: string; projectId?: string }) => {
      if (payload.workspaceId === workspace.id && payload.projectId === projectId) onNavigate(`/workspaces/${workspace.id}`)
    }
    const presenceInitial = (payload: { workspaceId?: string; userIds?: string[] }) => {
      if (payload.workspaceId === workspace.id && Array.isArray(payload.userIds)) setOnlineUserIds(payload.userIds.filter((id) => typeof id === 'string'))
    }
    const presenceOnline = (payload: { workspaceId?: string; userId?: string }) => {
      if (payload.workspaceId === workspace.id && typeof payload.userId === 'string') setOnlineUserIds((current) => current.includes(payload.userId!) ? current : [...current, payload.userId!])
    }
    const presenceOffline = (payload: { workspaceId?: string; userId?: string }) => {
      if (payload.workspaceId === workspace.id && typeof payload.userId === 'string') setOnlineUserIds((current) => current.filter((id) => id !== payload.userId))
    }
    socket.on('workspace:roleChanged', refreshProject)
    socket.on('workspace:ownershipTransferred', refreshProject)
    socket.on('workspace:memberAdded', refreshProject)
    socket.on('workspace:memberRemoved', memberRemoved)
    socket.on('workspace:accessRevoked', accessRevoked)
    socket.on('project:updated', projectUpdated)
    socket.on('project:deleted', projectDeleted)
    socket.on('presence:initial', presenceInitial)
    socket.on('presence:online', presenceOnline)
    socket.on('presence:offline', presenceOffline)
    return () => {
      socket.off('workspace:roleChanged', refreshProject)
      socket.off('workspace:ownershipTransferred', refreshProject)
      socket.off('workspace:memberAdded', refreshProject)
      socket.off('workspace:memberRemoved', memberRemoved)
      socket.off('workspace:accessRevoked', accessRevoked)
      socket.off('project:updated', projectUpdated)
      socket.off('project:deleted', projectDeleted)
      socket.off('presence:initial', presenceInitial)
      socket.off('presence:online', presenceOnline)
      socket.off('presence:offline', presenceOffline)
    }
  }, [socket, workspace, loadProject, user?.id, onNavigate, projectId])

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

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-full border border-[#e1e7dc] bg-[#fffefa] p-1">
              <button type="button" aria-pressed={!showConversation && !showAIReport} onClick={() => { setShowConversation(false); setShowAIReport(false) }} className={`rounded-full px-4 py-2 text-xs font-semibold transition ${!showConversation && !showAIReport ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>Project tasks</button>
              <button type="button" aria-pressed={showConversation} onClick={() => { setShowConversation(true); setShowAIReport(false) }} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition ${showConversation ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>
                Conversation
                {workspace && countFor(workspace.id, project.id) > 0 && <span className="rounded-full bg-[#005b32] px-1.5 py-0.5 text-[9px] font-bold text-white">{countFor(workspace.id, project.id) > 99 ? '99+' : countFor(workspace.id, project.id)}</span>}
              </button>
              <button type="button" aria-pressed={showAIReport} onClick={() => { setShowConversation(false); setShowAIReport(true) }} className={`rounded-full px-4 py-2 text-xs font-semibold transition ${showAIReport ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>AI progress report</button>
            </div>
            {(showConversation || showAIReport) && <button type="button" onClick={() => { setShowConversation(false); setShowAIReport(false) }} className="text-xs font-medium text-[#5d765f] hover:text-[#005b32]">Back to tasks</button>}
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

          {showAIReport ? (
            <ProjectAIReport workspaceId={workspace.id} projectId={project.id} />
          ) : showConversation ? (
            <ChatPanel projectId={project.id} workspaceId={workspace.id} conversationName={`${project.name} conversation`} contextName={workspace.name} memberCount={workspace.members.length} memberUserIds={workspace.members.flatMap((member) => member.user?.id ? [member.user.id] : [])} onlineUserIds={onlineUserIds} onUnauthorized={() => { logout(); onNavigate('/login') }} onUnreadCountChange={(count) => setCountFor(workspace.id, project.id, count)} />
          ) : (
            <TaskBoard projectId={project.id} workspaceId={workspace.id} members={workspace.members} onlineUserIds={onlineUserIds} onUnauthorized={() => { logout(); onNavigate('/login') }} onAccessRevoked={() => onNavigate('/dashboard')} />
          )}
        </div>
      ) : null}
    </WorkspaceLayout>
  )
}
