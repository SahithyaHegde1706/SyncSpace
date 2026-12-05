import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ApiError,
  createProject,
  getWorkspace,
  getWorkspaceMembers,
  getWorkspaceProjects,
  type ProjectCreateInput,
  type ProjectPriority,
  type ProjectStatus,
  type ProjectSummary,
  type WorkspaceMemberSummary,
  type WorkspaceSummary,
} from '../lib/api'
import { useAuth } from '../contexts/useAuth'
import { WorkspaceLayout } from './WorkspaceLayout'
import { ChatPanel } from './ChatPanel'
import { useWorkspaceRoom } from '../realtime/useRooms'
import { useConversationUnreadCounts } from '../realtime/useConversationUnreadCounts'
import { WorkspaceAIChat } from './WorkspaceAIChat'
import { MeetingNotes } from './MeetingNotes'
import { WorkspaceSearch } from './WorkspaceSearch'

interface WorkspacePageProps {
  workspaceId: string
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
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value))
}

function statusClass(status: ProjectStatus) {
  if (status === 'active') return 'bg-[#e8f4e9] text-[#28633a]'
  if (status === 'completed') return 'bg-[#edf0ea] text-[#657266]'
  if (status === 'on-hold') return 'bg-[#fbf0d9] text-[#8a651d]'
  return 'bg-[#eaf0f4] text-[#536c82]'
}

function MemberAvatar({ member, isOnline }: { member: WorkspaceMemberSummary; isOnline: boolean }) {
  const name = member.user?.name ?? 'Former member'
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
  return (
    <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#fffefa] bg-[#e8eee4] text-[10px] font-semibold text-[#547358]" title={`${name} · ${isOnline ? 'Online' : 'Offline'}`}>
      {member.user?.avatar ? <img src={member.user.avatar} alt="" className="h-full w-full object-cover" /> : initials}
      <span aria-label={isOnline ? 'Online' : 'Offline'} className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border-2 border-white ${isOnline ? 'bg-[#4f9862]' : 'bg-[#c5ccc3]'}`} />
    </div>
  )
}

export function WorkspacePage({ workspaceId, openConversation = false, onLogout, onNavigate }: WorkspacePageProps) {
  const { user, logout } = useAuth()
  const { socket, isConnected } = useWorkspaceRoom(workspaceId)
  const { countFor, setCountFor } = useConversationUnreadCounts()
  const [workspace, setWorkspace] = useState<WorkspaceSummary | null>(null)
  const [members, setMembers] = useState<WorkspaceMemberSummary[]>([])
  const [projects, setProjects] = useState<ProjectSummary[]>([])
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [showConversation, setShowConversation] = useState(openConversation)
  const [showAI, setShowAI] = useState(false)
  const [showMeetingNotes, setShowMeetingNotes] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [searchNoteId, setSearchNoteId] = useState<string | undefined>()
  const [isSaving, setIsSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<ProjectStatus>('planning')
  const [priority, setPriority] = useState<ProjectPriority>('medium')
  const [startDate, setStartDate] = useState('')
  const [dueDate, setDueDate] = useState('')

  const handleError = useCallback((caught: unknown) => {
    if (caught instanceof ApiError && caught.status === 401) {
      logout()
      onNavigate('/login')
      return
    }
    setError(errorMessage(caught))
  }, [logout, onNavigate])

  const handleAIUnauthorized = useCallback(() => {
    logout()
    onNavigate('/login')
  }, [logout, onNavigate])

  const loadWorkspace = useCallback(async (signal: AbortSignal) => {
    try {
      const [workspaceResponse, memberResponse, projectResponse] = await Promise.all([
        getWorkspace(workspaceId, signal),
        getWorkspaceMembers(workspaceId, signal),
        getWorkspaceProjects(workspaceId, signal),
      ])
      if (signal.aborted) return
      setWorkspace(workspaceResponse.workspace)
      setMembers(memberResponse.members)
      setProjects(projectResponse.projects)
    } catch (caught) {
      if (!signal.aborted) handleError(caught)
    } finally {
      if (!signal.aborted) setIsLoading(false)
    }
  }, [workspaceId, handleError])

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => { void loadWorkspace(controller.signal) }, 0)
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [loadWorkspace])

  useEffect(() => {
    if (!socket) return
    const presenceInitial = (payload: { workspaceId?: string; userIds?: string[] }) => {
      if (payload.workspaceId === workspaceId && Array.isArray(payload.userIds)) setOnlineUserIds(payload.userIds.filter((id) => typeof id === 'string'))
    }
    const presenceOnline = (payload: { workspaceId?: string; userId?: string }) => {
      if (payload.workspaceId === workspaceId && typeof payload.userId === 'string') setOnlineUserIds((current) => current.includes(payload.userId!) ? current : [...current, payload.userId!])
    }
    const presenceOffline = (payload: { workspaceId?: string; userId?: string }) => {
      if (payload.workspaceId === workspaceId && typeof payload.userId === 'string') setOnlineUserIds((current) => current.filter((id) => id !== payload.userId))
    }
    const refreshWorkspace = (payload: { workspaceId?: string }) => {
      if (payload.workspaceId && payload.workspaceId !== workspaceId) return
      const controller = new AbortController()
      void loadWorkspace(controller.signal)
    }
    const accessRevoked = (payload: { workspaceId?: string }) => { if (payload.workspaceId === workspaceId) onNavigate('/dashboard') }
    socket.on('presence:initial', presenceInitial)
    socket.on('presence:online', presenceOnline)
    socket.on('presence:offline', presenceOffline)
    socket.on('workspace:memberAdded', refreshWorkspace)
    socket.on('workspace:memberRemoved', refreshWorkspace)
    socket.on('workspace:roleChanged', refreshWorkspace)
    socket.on('workspace:ownershipTransferred', refreshWorkspace)
    socket.on('project:created', refreshWorkspace)
    socket.on('project:updated', refreshWorkspace)
    socket.on('project:deleted', refreshWorkspace)
    socket.on('workspace:accessRevoked', accessRevoked)
    return () => {
      socket.off('presence:initial', presenceInitial)
      socket.off('presence:online', presenceOnline)
      socket.off('presence:offline', presenceOffline)
      socket.off('workspace:memberAdded', refreshWorkspace)
      socket.off('workspace:memberRemoved', refreshWorkspace)
      socket.off('workspace:roleChanged', refreshWorkspace)
      socket.off('workspace:ownershipTransferred', refreshWorkspace)
      socket.off('project:created', refreshWorkspace)
      socket.off('project:updated', refreshWorkspace)
      socket.off('project:deleted', refreshWorkspace)
      socket.off('workspace:accessRevoked', accessRevoked)
    }
  }, [socket, workspaceId, loadWorkspace, onNavigate, isConnected])

  const actorMembership = useMemo(() => members.find((member) => member.user?.id === user?.id), [members, user?.id])
  const canCreateProject = actorMembership?.role === 'owner' || actorMembership?.role === 'admin'

  const resetForm = () => {
    setName('')
    setDescription('')
    setStatus('planning')
    setPriority('medium')
    setStartDate('')
    setDueDate('')
    setFormError('')
  }

  const handleCreateProject = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanName = name.trim()
    if (!cleanName || cleanName.length > 100) {
      setFormError('Project name must be between 1 and 100 characters.')
      return
    }
    if (description.trim().length > 2000) {
      setFormError('Description must be 2000 characters or fewer.')
      return
    }
    if (startDate && dueDate && dueDate < startDate) {
      setFormError('Due date cannot be earlier than the start date.')
      return
    }

    const input: ProjectCreateInput = {
      name: cleanName,
      ...(description.trim() ? { description: description.trim() } : {}),
      status,
      priority,
      ...(startDate ? { startDate } : {}),
      ...(dueDate ? { dueDate } : {}),
    }
    setIsSaving(true)
    setFormError('')
    try {
      const result = await createProject(workspaceId, input)
      setProjects((current) => [result.project, ...current])
      setSuccessMessage(result.message)
      setIsCreating(false)
      resetForm()
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        logout()
        onNavigate('/login')
      } else setFormError(errorMessage(caught))
    } finally {
      setIsSaving(false)
    }
  }

  const sidebarWorkspaces = workspace ? [workspace] : []

  return (
    <WorkspaceLayout activePath={`/workspaces/${workspaceId}`} onLogout={onLogout} onNavigate={onNavigate} workspaces={sidebarWorkspaces}>
      {isLoading ? (
        <div className="flex min-h-[55vh] items-center justify-center text-sm text-[#718073]" role="status">
          <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" /> Loading workspace...
        </div>
      ) : error ? (
        <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-[#efd4d0] bg-[#fffefa] p-7 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#fff0ed] text-lg text-[#943d34]" aria-hidden="true">!</div>
          <h1 className="mt-4 text-lg font-semibold text-[#26382d]">Workspace unavailable</h1>
          <p role="alert" className="mt-2 text-sm leading-6 text-[#8b716d]">{error}</p>
          <div className="mt-5 flex justify-center gap-2">
            <button type="button" onClick={() => onNavigate('/dashboard')} className="rounded-full border border-[#d7dfd4] px-4 py-2 text-sm font-medium text-[#526255]">Back to overview</button>
            <button type="button" onClick={() => { setIsLoading(true); setError(''); const controller = new AbortController(); void loadWorkspace(controller.signal) }} className="rounded-full bg-[#005b32] px-4 py-2 text-sm font-semibold text-white">Try again</button>
          </div>
        </div>
      ) : workspace ? (
        <div className="space-y-9">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#899488]">
            <button type="button" onClick={() => onNavigate('/dashboard')} className="hover:text-[#005b32]">Overview</button>
            <span aria-hidden="true">/</span><span className="font-medium text-[#58705c]">{workspace.name}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-full border border-[#e1e7dc] bg-[#fffefa] p-1">
              <button type="button" aria-pressed={!showConversation && !showAI && !showMeetingNotes && !showSearch} onClick={() => { setShowConversation(false); setShowAI(false); setShowMeetingNotes(false); setShowSearch(false) }} className={`rounded-full px-4 py-2 text-xs font-semibold transition ${!showConversation && !showAI && !showMeetingNotes && !showSearch ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>Overview &amp; projects</button>
              <button type="button" aria-pressed={showConversation} onClick={() => { setShowAI(false); setShowMeetingNotes(false); setShowSearch(false); setShowConversation(true) }} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition ${showConversation ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>
                Conversation
                {countFor(workspace.id) > 0 && <span className="rounded-full bg-[#005b32] px-1.5 py-0.5 text-[9px] font-bold text-white">{countFor(workspace.id) > 99 ? '99+' : countFor(workspace.id)}</span>}
              </button>
              <button type="button" aria-pressed={showAI} onClick={() => { setShowConversation(false); setShowMeetingNotes(false); setShowSearch(false); setShowAI(true) }} className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition ${showAI ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>
                <span aria-hidden="true">✦</span> AI Assistant
              </button>
              <button type="button" aria-pressed={showMeetingNotes} onClick={() => { setSearchNoteId(undefined); setShowConversation(false); setShowAI(false); setShowSearch(false); setShowMeetingNotes(true) }} className={`rounded-full px-4 py-2 text-xs font-semibold transition ${showMeetingNotes ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>Meeting notes</button>
              <button type="button" aria-pressed={showSearch} onClick={() => { setShowConversation(false); setShowAI(false); setShowMeetingNotes(false); setShowSearch(true) }} className={`rounded-full px-4 py-2 text-xs font-semibold transition ${showSearch ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#778477] hover:text-[#405644]'}`}>Search</button>
            </div>
            {(showConversation || showAI || showMeetingNotes || showSearch) && <button type="button" onClick={() => { setShowConversation(false); setShowAI(false); setShowMeetingNotes(false); setShowSearch(false) }} className="text-xs font-medium text-[#5d765f] hover:text-[#005b32]">Back to projects</button>}
          </div>
          {showSearch ? (
            <WorkspaceSearch key={workspace.id} workspaceId={workspace.id} onUnauthorized={handleAIUnauthorized} onOpenSource={(section, id) => {
              setShowSearch(false)
              if (section === 'projects' && id) { onNavigate(`/projects/${encodeURIComponent(id)}`); return }
              if (section === 'conversation') { onNavigate(id ? `/projects/${encodeURIComponent(id)}?conversation=1` : `/workspaces/${encodeURIComponent(workspace.id)}?conversation=1`); return }
              if (section === 'meeting-notes') setSearchNoteId(id)
              setShowMeetingNotes(section === 'meeting-notes')
              setShowAI(false)
            }} />
          ) : showMeetingNotes ? (
            <MeetingNotes key={workspace.id} workspaceId={workspace.id} initialNoteId={searchNoteId} projects={projects} members={members} canCreateTasks={canCreateProject} onUnauthorized={handleAIUnauthorized} />
          ) : showAI ? (
            <WorkspaceAIChat
              key={workspace.id}
              workspaceId={workspace.id}
              workspaceName={workspace.name}
              projects={projects}
              members={members}
              canCreateTasks={canCreateProject}
              onUnauthorized={handleAIUnauthorized}
            />
          ) : showConversation ? (
            <ChatPanel workspaceId={workspace.id} conversationName="General conversation" contextName={workspace.name} memberCount={members.length} memberUserIds={members.flatMap((member) => member.user?.id ? [member.user.id] : [])} onlineUserIds={onlineUserIds} onUnauthorized={() => { logout(); onNavigate('/login') }} onUnreadCountChange={(count) => setCountFor(workspace.id, null, count)} />
          ) : <>
          <section className="rounded-[1.8rem] border border-[#e1e7dc] bg-[#fffefa] p-6 shadow-[0_16px_48px_rgba(35,55,39,0.045)] sm:p-9">
            <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-[#eff3eb] px-2.5 py-1 text-[10px] font-semibold tracking-wide text-[#58765d] uppercase">Workspace</span>
                  <span className="rounded-full border border-[#e4e9e1] px-2.5 py-1 text-[10px] font-medium capitalize text-[#7b887b]">{workspace.visibility}</span>
                </div>
                <h1 className="font-display mt-3 break-words text-3xl font-semibold tracking-[-0.04em] sm:text-4xl">{workspace.name}</h1>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-[#768477]">{workspace.description || 'A shared space for focused, collaborative work.'}</p>
                <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#7d897d]">
                  <span>Owner <strong className="ml-1 font-semibold text-[#3a4b3d]">{workspace.owner?.name ?? 'Unavailable'}</strong></span>
                  <span>{members.length} {members.length === 1 ? 'member' : 'members'}</span>
                </div>
              </div>
              {canCreateProject && (
                <button type="button" onClick={() => { setSuccessMessage(''); setIsCreating(true) }} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#005b32] px-5 text-sm font-semibold text-white hover:bg-[#004928] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]">
                  <span className="text-lg leading-none" aria-hidden="true">+</span> Create project
                </button>
              )}
            </div>
          </section>

          {successMessage && <p role="status" className="rounded-xl border border-[#cfe0cf] bg-[#f1f7ef] px-4 py-3 text-sm text-[#285d38]">{successMessage}</p>}

          <section aria-labelledby="projects-heading">
            <div className="mb-4 flex items-end justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.16em] text-[#8a988a] uppercase">Work in motion</p>
                <h2 id="projects-heading" className="font-display mt-1 text-xl font-semibold tracking-[-0.025em]">Projects <span className="ml-1 text-sm font-medium text-[#99a197]">{projects.length}</span></h2>
              </div>
            </div>
            {projects.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#cbd8c9] bg-[#fffefa]/70 px-6 py-10 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eaf0e7] text-xl text-[#55765b]" aria-hidden="true">▦</div>
                <h3 className="mt-4 text-base font-semibold text-[#26382d]">No projects in this space yet</h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#7a887b]">Start a project to give your team a clear place for goals, dates, and next steps.</p>
                {canCreateProject && <button type="button" onClick={() => setIsCreating(true)} className="mt-5 rounded-full border border-[#b8cbb9] bg-white px-4 py-2 text-sm font-semibold text-[#005b32] hover:bg-[#f4f7f1]">Create your first project</button>}
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                {projects.map((project) => (
                  <button key={project.id} type="button" onClick={() => onNavigate(`/projects/${project.id}`)} className="group rounded-2xl border border-[#e1e7dc] bg-[#fffefa] p-5 text-left shadow-[0_8px_28px_rgba(35,55,39,0.025)] transition hover:-translate-y-0.5 hover:border-[#c4d5c4] hover:shadow-[0_14px_34px_rgba(35,55,39,0.07)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]">
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#edf2e9] text-[#55765b]" aria-hidden="true">▦</span>
                      <span className="flex items-center gap-2">
                        {countFor(workspace.id, project.id) > 0 && <span className="rounded-full bg-[#005b32] px-2 py-1 text-[9px] font-bold text-white">{countFor(workspace.id, project.id)} unread</span>}
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize ${statusClass(project.status)}`}>{project.status.replace('-', ' ')}</span>
                      </span>
                    </div>
                    <h3 className="mt-4 line-clamp-1 font-display text-lg font-semibold tracking-[-0.02em] group-hover:text-[#005b32]">{project.name}</h3>
                    <p className="mt-1.5 line-clamp-2 min-h-10 text-sm leading-5 text-[#788579]">{project.description || 'No project description added.'}</p>
                    <div className="mt-5 flex items-center justify-between border-t border-[#edf0e9] pt-3 text-xs">
                      <span className="capitalize text-[#7c897d]">{project.priority} priority</span>
                      <span className="text-[#899488]">Due {formatDate(project.dueDate)}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="members-heading" className="rounded-2xl border border-[#e1e7dc] bg-[#fffefa] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.16em] text-[#8a988a] uppercase">People in this space</p>
                <h2 id="members-heading" className="font-display mt-1 text-lg font-semibold tracking-[-0.025em]">Members</h2>
              </div>
              <div className="flex items-center">
                {members.slice(0, 6).map((member, index) => <span key={member.user?.id ?? `${member.role}-${index}`} className={index ? '-ml-2' : ''}><MemberAvatar member={member} isOnline={onlineUserIds.includes(member.user?.id ?? '')} /></span>)}
                {members.length > 6 && <span className="-ml-2 flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#fffefa] bg-[#f0f2eb] text-[10px] font-semibold text-[#718073]">+{members.length - 6}</span>}
              </div>
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {members.map((member, index) => (
                <div key={member.user?.id ?? `${member.role}-${index}`} className="flex min-w-0 items-center gap-3 rounded-xl bg-[#fafbf7] px-3 py-2.5">
                  <MemberAvatar member={member} isOnline={onlineUserIds.includes(member.user?.id ?? '')} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#35463a]">{member.user?.name ?? 'Former member'}</p>
                    <p className="truncate text-xs text-[#909b90]">{member.user?.email ?? 'Profile unavailable'}</p>
                  </div>
                  <span className="rounded-full bg-white px-2 py-1 text-[10px] font-medium capitalize text-[#718073]">{member.role}</span>
                </div>
              ))}
            </div>
          </section>
          </>}
        </div>
      ) : null}

      {isCreating && workspace && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#17251d]/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) setIsCreating(false) }}>
          <section role="dialog" aria-modal="true" aria-labelledby="create-project-heading" className="max-h-[95vh] w-full max-w-xl overflow-y-auto rounded-t-[1.75rem] border border-[#e2e8df] bg-[#fffefa] p-6 shadow-2xl sm:rounded-[1.75rem] sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold tracking-[0.15em] text-[#65836a] uppercase">{workspace.name}</p>
                <h2 id="create-project-heading" className="font-display mt-1 text-2xl font-semibold tracking-[-0.035em]">Create a project</h2>
                <p className="mt-2 text-sm text-[#7b887b]">Set a direction, then refine it with your team.</p>
              </div>
              <button type="button" disabled={isSaving} onClick={() => setIsCreating(false)} className="rounded-full p-2 text-lg leading-none text-[#819082] hover:bg-[#f0f2eb] disabled:opacity-50" aria-label="Close">×</button>
            </div>
            <form onSubmit={handleCreateProject} className="mt-6 space-y-4" noValidate>
              <div className="space-y-1.5">
                <label htmlFor="project-name" className="text-sm font-medium text-[#2b3b30]">Project name</label>
                <input id="project-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} autoFocus className="h-11 w-full rounded-xl border border-[#dfe5dc] bg-white px-3.5 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10" placeholder="Website relaunch" />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="project-description" className="text-sm font-medium text-[#2b3b30]">Description <span className="font-normal text-[#98a297]">(optional)</span></label>
                <textarea id="project-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} rows={3} className="w-full resize-y rounded-xl border border-[#dfe5dc] bg-white px-3.5 py-3 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10" placeholder="What does success look like?" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="project-status" className="text-sm font-medium text-[#2b3b30]">Status</label>
                  <select id="project-status" value={status} onChange={(event) => setStatus(event.target.value as ProjectStatus)} className="h-11 w-full rounded-xl border border-[#dfe5dc] bg-white px-3 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10">
                    <option value="planning">Planning</option><option value="active">Active</option><option value="on-hold">On hold</option><option value="completed">Completed</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="project-priority" className="text-sm font-medium text-[#2b3b30]">Priority</label>
                  <select id="project-priority" value={priority} onChange={(event) => setPriority(event.target.value as ProjectPriority)} className="h-11 w-full rounded-xl border border-[#dfe5dc] bg-white px-3 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10">
                    <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="project-start-date" className="text-sm font-medium text-[#2b3b30]">Start date <span className="font-normal text-[#98a297]">(optional)</span></label>
                  <input id="project-start-date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="h-11 w-full rounded-xl border border-[#dfe5dc] bg-white px-3 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="project-due-date" className="text-sm font-medium text-[#2b3b30]">Due date <span className="font-normal text-[#98a297]">(optional)</span></label>
                  <input id="project-due-date" type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className="h-11 w-full rounded-xl border border-[#dfe5dc] bg-white px-3 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10" />
                </div>
              </div>
              {formError && <p role="alert" className="rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-3.5 py-3 text-sm text-[#943d34]">{formError}</p>}
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <button type="button" disabled={isSaving} onClick={() => { setIsCreating(false); resetForm() }} className="h-11 rounded-full border border-[#d7dfd4] bg-white px-5 text-sm font-medium text-[#526255] hover:bg-[#f8f9f5] disabled:opacity-50">Cancel</button>
                <button type="submit" disabled={isSaving} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#005b32] px-5 text-sm font-semibold text-white hover:bg-[#004928] disabled:cursor-wait disabled:opacity-60">
                  {isSaving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
                  {isSaving ? 'Creating...' : 'Create project'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </WorkspaceLayout>
  )
}
