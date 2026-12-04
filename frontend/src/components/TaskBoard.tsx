import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ApiError,
  createTask,
  deleteTask,
  getProjectTasks,
  updateTask,
  type TaskInput,
  type TaskPriority,
  type TaskStatus,
  type TaskSummary,
  type WorkspaceMemberSummary,
} from '../lib/api'
import { useAuth } from '../contexts/useAuth'
import { useProjectRoom } from '../realtime/useRooms'

interface TaskBoardProps {
  projectId: string
  members: WorkspaceMemberSummary[]
  onUnauthorized: () => void
  workspaceId: string
  onAccessRevoked: () => void
  onlineUserIds: string[]
}

const columns: Array<{ status: TaskStatus; title: string; color: string }> = [
  { status: 'todo', title: 'To do', color: 'bg-[#dce6df]' },
  { status: 'in-progress', title: 'In progress', color: 'bg-[#e8e3ce]' },
  { status: 'in-review', title: 'In review', color: 'bg-[#dce5ed]' },
  { status: 'completed', title: 'Completed', color: 'bg-[#cfe3d2]' },
]
const priorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent']
const statusOptions: Array<{ value: TaskStatus; label: string }> = [
  { value: 'todo', label: 'To do' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'in-review', label: 'In review' },
  { value: 'completed', label: 'Completed' },
]
const fieldClass = 'mt-1.5 w-full rounded-xl border border-[#dfe6dc] bg-white px-3.5 py-2.5 text-sm text-[#26382d] outline-none transition placeholder:text-[#a0aaa0] focus:border-[#669273] focus:ring-2 focus:ring-[#005b32]/10'

interface TaskFormState {
  title: string
  description: string
  assignees: string[]
  status: TaskStatus
  priority: TaskPriority
  startDate: string
  dueDate: string
}

const emptyForm: TaskFormState = { title: '', description: '', assignees: [], status: 'todo', priority: 'medium', startDate: '', dueDate: '' }

function errorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Please try again.'
}

function dateLabel(value: string | null) {
  if (!value) return 'No due date'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'No due date' : new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date)
}

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
}

function toForm(task: TaskSummary): TaskFormState {
  return {
    title: task.title,
    description: task.description ?? '',
    assignees: task.assignees,
    status: task.status,
    priority: task.priority,
    startDate: task.startDate?.slice(0, 10) ?? '',
    dueDate: task.dueDate?.slice(0, 10) ?? '',
  }
}

function toInput(form: TaskFormState): TaskInput {
  return {
    title: form.title.trim(),
    description: form.description.trim(),
    assignees: form.assignees,
    status: form.status,
    priority: form.priority,
    startDate: form.startDate || '',
    dueDate: form.dueDate || '',
  }
}

export function TaskBoard({ projectId, members, onUnauthorized, workspaceId, onAccessRevoked, onlineUserIds }: TaskBoardProps) {
  const { user } = useAuth()
  const { socket } = useProjectRoom(projectId)
  const [tasks, setTasks] = useState<TaskSummary[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [isCreating, setIsCreating] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [form, setForm] = useState<TaskFormState>(emptyForm)
  const [formError, setFormError] = useState('')
  const [selectedTask, setSelectedTask] = useState<TaskSummary | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<TaskStatus | ''>('')
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | ''>('')
  const [assigneeFilter, setAssigneeFilter] = useState('')
  const reloadController = useRef<AbortController | null>(null)

  const currentRole = members.find((member) => member.user?.id === user?.id)?.role
  const canManage = currentRole === 'owner' || currentRole === 'admin'

  const handleApiError = useCallback((caught: unknown) => {
    if (caught instanceof ApiError && caught.status === 401) {
      onUnauthorized()
      return
    }
    if (caught instanceof ApiError && caught.status === 403) setActionError('You do not have permission to make that change.')
    else setActionError(errorMessage(caught))
  }, [onUnauthorized])

  const loadTasks = useCallback(async (signal: AbortSignal, showLoading = true) => {
    if (showLoading) setIsLoading(true)
    setError('')
    try {
      const response = await getProjectTasks(projectId, {
        ...(priorityFilter ? { priority: priorityFilter } : {}),
        ...(assigneeFilter ? { assignee: assigneeFilter } : {}),
      }, signal)
      if (!signal.aborted) setTasks(response.tasks)
    } catch (caught) {
      if (!signal.aborted) {
        if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
        else setError(errorMessage(caught))
      }
    } finally {
      if (!signal.aborted && showLoading) setIsLoading(false)
    }
  }, [projectId, priorityFilter, assigneeFilter, onUnauthorized])

  const reload = useCallback(() => {
    reloadController.current?.abort()
    const controller = new AbortController()
    reloadController.current = controller
    void loadTasks(controller.signal)
  }, [loadTasks])

  useEffect(() => () => reloadController.current?.abort(), [])

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => { void loadTasks(controller.signal) }, 0)
    return () => { window.clearTimeout(timeout); controller.abort() }
  }, [loadTasks])

  useEffect(() => {
    if (!socket) return
    let timer = 0
    const refreshForProject = (payload: { projectId?: string; task?: TaskSummary }) => {
      if (payload?.projectId !== projectId) return
      if (payload.task && selectedTask?.id === payload.task.id) setSelectedTask(payload.task)
      window.clearTimeout(timer)
      timer = window.setTimeout(reload, 120)
    }
    const refreshAfterDelete = (payload: { projectId?: string; taskId?: string }) => {
      if (payload?.projectId !== projectId) return
      if (selectedTask?.id === payload.taskId) setSelectedTask(null)
      window.clearTimeout(timer)
      timer = window.setTimeout(reload, 120)
    }
    const accessRevoked = (payload: { workspaceId?: string }) => { if (payload?.workspaceId === workspaceId) onAccessRevoked() }
    const onReconnect = () => reload()
    socket.on('connect', onReconnect)
    socket.on('task:created', refreshForProject)
    socket.on('task:updated', refreshForProject)
    socket.on('task:statusChanged', refreshForProject)
    socket.on('task:assigned', refreshForProject)
    socket.on('task:deleted', refreshAfterDelete)
    socket.on('workspace:accessRevoked', accessRevoked)
    return () => {
      window.clearTimeout(timer)
      socket.off('task:created', refreshForProject)
      socket.off('task:updated', refreshForProject)
      socket.off('task:statusChanged', refreshForProject)
      socket.off('task:assigned', refreshForProject)
      socket.off('task:deleted', refreshAfterDelete)
      socket.off('workspace:accessRevoked', accessRevoked)
      socket.off('connect', onReconnect)
    }
  }, [socket, projectId, workspaceId, selectedTask?.id, reload, onAccessRevoked])

  const visibleTasks = useMemo(() => tasks.filter((task) => {
    if (statusFilter && task.status !== statusFilter) return false
    return task.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
  }), [tasks, statusFilter, search])

  const openCreate = () => {
    setForm(emptyForm); setFormError(''); setActionError(''); setIsCreating(true); setNotice('')
  }

  const submitForm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError('')
    if (!form.title.trim() || form.title.trim().length > 150) return setFormError('Enter a title between 1 and 150 characters.')
    if (form.description.length > 3000) return setFormError('Description must be 3000 characters or fewer.')
    if (form.startDate && form.dueDate && form.dueDate < form.startDate) return setFormError('Due date cannot be earlier than start date.')
    if (new Set(form.assignees).size !== form.assignees.length) return setFormError('An assignee can only be selected once.')
    setIsSaving(true); setActionError('')
    try {
      if (isCreating) {
        await createTask(projectId, toInput(form))
        setIsCreating(false)
        setNotice('Task created successfully.')
      } else if (selectedTask) {
        const response = await updateTask(selectedTask.id, toInput(form))
        setSelectedTask(response.task)
        setIsEditing(false)
        setNotice('Task updated successfully.')
      }
      reload()
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      else setActionError(errorMessage(caught))
    } finally {
      setIsSaving(false)
    }
  }

  const changeStatus = async (task: TaskSummary, status: TaskStatus) => {
    setActionError('')
    try {
      const response = await updateTask(task.id, { status })
      setSelectedTask(response.task)
      setNotice('Task status updated.')
      reload()
    } catch (caught) { handleApiError(caught) }
  }

  const removeTask = async () => {
    if (!selectedTask || !window.confirm(`Delete “${selectedTask.title}”? This cannot be undone.`)) return
    setActionError('')
    try {
      await deleteTask(selectedTask.id)
      setSelectedTask(null)
      setNotice('Task deleted.')
      reload()
    } catch (caught) { handleApiError(caught) }
  }

  const memberById = new Map(members.flatMap((member) => member.user ? [[member.user.id, member.user] as const] : []))

  return (
    <section className="space-y-5" aria-label="Project task board">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-semibold tracking-[0.16em] text-[#8a988a] uppercase">Project work</p>
          <h2 className="font-display mt-1 text-2xl font-semibold tracking-[-0.03em] text-[#26382d]">Task board</h2>
          <p className="mt-1 text-sm text-[#7b887b]">Keep the next steps visible and moving.</p>
        </div>
        {canManage && <button type="button" onClick={openCreate} className="rounded-full bg-[#005b32] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#074c2d]">+ Create task</button>}
      </div>

      {notice && <div role="status" className="flex items-center justify-between rounded-xl border border-[#d5e6d5] bg-[#f0f7ef] px-4 py-3 text-sm text-[#376647]">{notice}<button type="button" onClick={() => setNotice('')} className="ml-3 text-xs underline">Dismiss</button></div>}
      {actionError && <div role="alert" className="rounded-xl border border-[#efd4d0] bg-[#fff5f2] px-4 py-3 text-sm text-[#943d34]">{actionError}</div>}

      <div className="grid gap-2 rounded-2xl border border-[#e1e7dc] bg-[#fffefa] p-3 sm:grid-cols-2 xl:grid-cols-[minmax(200px,1fr)_170px_160px_190px]">
        <label className="text-xs font-medium text-[#647466]">Search tasks
          <input className={fieldClass} type="search" placeholder="Search by title" value={search} onChange={(event) => setSearch(event.target.value)} />
        </label>
        <label className="text-xs font-medium text-[#647466]">Status
          <select className={fieldClass} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as TaskStatus | '')}>
            <option value="">All statuses</option>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-[#647466]">Priority
          <select className={fieldClass} value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value as TaskPriority | '')}>
            <option value="">All priorities</option>{priorities.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-[#647466]">Assignee
          <select className={fieldClass} value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)}>
            <option value="">Anyone</option>{members.filter((member) => member.user).map((member) => <option key={member.user!.id} value={member.user!.id}>{member.user!.name}</option>)}
          </select>
        </label>
      </div>

      {isLoading ? (
        <div className="flex min-h-52 items-center justify-center text-sm text-[#718073]" role="status"><span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" /> Loading tasks...</div>
      ) : error ? (
        <div className="rounded-2xl border border-[#efd4d0] bg-[#fffefa] p-7 text-center"><p role="alert" className="text-sm text-[#8b716d]">{error}</p><button type="button" onClick={reload} className="mt-4 rounded-full bg-[#005b32] px-4 py-2 text-sm font-semibold text-white">Try again</button></div>
      ) : (
        <div className="-mx-4 overflow-x-auto px-4 pb-3 sm:-mx-7 sm:px-7 xl:-mx-10 xl:px-10">
          <div className="grid min-w-[1080px] grid-cols-4 gap-3">
            {columns.map((column) => {
              const columnTasks = visibleTasks.filter((task) => task.status === column.status)
              return (
                <section key={column.status} className="min-h-64 rounded-2xl border border-[#e3e8df] bg-[#f2f3ec] p-3" aria-label={`${column.title}, ${columnTasks.length} tasks`}>
                  <div className="mb-3 flex items-center justify-between px-1">
                    <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${column.color}`} /><h3 className="text-sm font-semibold text-[#405044]">{column.title}</h3></div>
                    <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[#7b887b]">{columnTasks.length}</span>
                  </div>
                  <div className="space-y-2.5">
                    {columnTasks.map((task) => (
                      <button key={task.id} type="button" onClick={() => { setSelectedTask(task); setIsEditing(false); setActionError('') }} className="block w-full rounded-xl border border-[#e6e9e1] bg-[#fffefa] p-3.5 text-left shadow-[0_4px_14px_rgba(35,55,39,0.035)] transition hover:-translate-y-0.5 hover:border-[#c9d8c9] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]">
                        <div className="flex items-start justify-between gap-2"><span className="line-clamp-2 text-sm font-semibold leading-5 text-[#304135]">{task.title}</span><span className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${task.priority === 'urgent' || task.priority === 'high' ? 'bg-[#f8e7df] text-[#984f32]' : task.priority === 'medium' ? 'bg-[#f7f0dc] text-[#88702d]' : 'bg-[#edf1e9] text-[#687968]'}`}>{task.priority}</span></div>
                        <span className="mt-2 inline-flex rounded-full bg-[#f1f4ed] px-2 py-0.5 text-[9px] font-medium capitalize text-[#708071]">{task.status.replace('-', ' ')}</span>
                        {task.description && <p className="mt-2 line-clamp-2 text-xs leading-5 text-[#859084]">{task.description}</p>}
                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#f0f1eb] pt-2.5"><span className="text-[10px] text-[#7b887b]">◷ {dateLabel(task.dueDate)}</span><div className="flex -space-x-1.5" aria-label="Assignees">{task.assignees.length ? task.assignees.slice(0, 3).map((id) => { const member = memberById.get(id); const isOnline = onlineUserIds.includes(id); return <span key={id} title={`${member?.name ?? 'Workspace member'} · ${isOnline ? 'Online' : 'Offline'}`} className={`relative flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border-2 bg-[#e4ede1] text-[8px] font-semibold text-[#47634b] ${isOnline ? 'border-[#72a17a]' : 'border-[#fffefa]'}`}>{member?.avatar ? <img src={member.avatar} alt="" className="h-full w-full object-cover" /> : initials(member?.name ?? 'Member')}<span className={`absolute bottom-0 right-0 h-2 w-2 rounded-full border border-white ${isOnline ? 'bg-[#4f9862]' : 'bg-[#c5ccc3]'}`} /></span> }) : <span className="text-[10px] text-[#a0aaa0]">Unassigned</span>}</div></div>
                      </button>
                    ))}
                    {columnTasks.length === 0 && <p className="rounded-xl border border-dashed border-[#d8dfd5] px-3 py-5 text-center text-xs text-[#9aa49a]">No tasks here</p>}
                  </div>
                </section>
              )
            })}
          </div>
        </div>
      )}

      {(isCreating || selectedTask) && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#17251d]/35 p-0 backdrop-blur-[2px] sm:items-center sm:p-5" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setIsCreating(false); setSelectedTask(null); setIsEditing(false) } }}>
          <section role="dialog" aria-modal="true" aria-labelledby="task-modal-title" className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-[1.6rem] border border-[#e5e9e0] bg-[#fffefa] p-5 shadow-2xl sm:rounded-[1.6rem] sm:p-7">
            <div className="flex items-start justify-between gap-4"><div><p className="text-[10px] font-semibold tracking-[0.15em] text-[#8a988a] uppercase">{isCreating ? 'New task' : isEditing ? 'Edit task' : 'Task details'}</p><h2 id="task-modal-title" className="font-display mt-1 text-xl font-semibold text-[#26382d]">{isCreating ? 'Create a task' : selectedTask?.title}</h2></div><button type="button" onClick={() => { setIsCreating(false); setSelectedTask(null); setIsEditing(false) }} className="rounded-full px-2 py-1 text-lg text-[#829082] hover:bg-[#f2f4ed]" aria-label="Close dialog">×</button></div>
            {isCreating || isEditing ? (
              <form onSubmit={(event) => { void submitForm(event) }} className="mt-5 space-y-3.5">
                <label className="block text-xs font-medium text-[#647466]">Title<input autoFocus className={fieldClass} maxLength={150} required value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
                <label className="block text-xs font-medium text-[#647466]">Description<textarea className={`${fieldClass} min-h-24 resize-y`} maxLength={3000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} placeholder="What needs to be done?" /></label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-medium text-[#647466]">Status<select className={fieldClass} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as TaskStatus })}>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                  <label className="text-xs font-medium text-[#647466]">Priority<select className={fieldClass} value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as TaskPriority })}>{priorities.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                  <label className="text-xs font-medium text-[#647466]">Start date<input className={fieldClass} type="date" value={form.startDate} onChange={(event) => setForm({ ...form, startDate: event.target.value })} /></label>
                  <label className="text-xs font-medium text-[#647466]">Due date<input className={fieldClass} type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></label>
                </div>
                <fieldset><legend className="mb-2 text-xs font-medium text-[#647466]">Assignees</legend><div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-[#e4e9e1] p-2">{members.filter((member) => member.user).map((member) => { const person = member.user!; const checked = form.assignees.includes(person.id); return <label key={person.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-[#445448] hover:bg-[#f4f6f0]"><input type="checkbox" checked={checked} onChange={() => setForm({ ...form, assignees: checked ? form.assignees.filter((id) => id !== person.id) : [...form.assignees, person.id] })} className="accent-[#005b32]" /><span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-[#e4ede1] text-[9px] font-semibold text-[#47634b]">{person.avatar ? <img src={person.avatar} alt="" className="h-full w-full object-cover" /> : initials(person.name)}</span>{person.name}<span className="ml-auto text-[10px] text-[#99a398]">{member.role}</span></label> })}{members.every((member) => !member.user) && <p className="p-2 text-xs text-[#8c988d]">No workspace members available.</p>}</div></fieldset>
                {formError && <p role="alert" className="text-xs text-[#943d34]">{formError}</p>}
                {actionError && <p role="alert" className="text-xs text-[#943d34]">{actionError}</p>}
                <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => { setIsCreating(false); setIsEditing(false) }} className="rounded-full border border-[#dce3d9] px-4 py-2 text-sm font-medium text-[#607064]">Cancel</button><button disabled={isSaving} className="rounded-full bg-[#005b32] px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">{isSaving ? 'Saving...' : isCreating ? 'Create task' : 'Save changes'}</button></div>
              </form>
            ) : selectedTask && (
              <div className="mt-5 space-y-4">
                <div className="flex flex-wrap gap-2"><span className="rounded-full bg-[#edf2eb] px-3 py-1 text-xs font-semibold capitalize text-[#547358]">{selectedTask.status.replace('-', ' ')}</span><span className="rounded-full bg-[#f7f0dc] px-3 py-1 text-xs font-semibold capitalize text-[#88702d]">{selectedTask.priority} priority</span></div>
                <p className="whitespace-pre-wrap text-sm leading-6 text-[#68776a]">{selectedTask.description || 'No description has been added.'}</p>
                <div className="grid gap-3 rounded-xl bg-[#f7f8f2] p-4 sm:grid-cols-2"><div><p className="text-[10px] font-semibold tracking-wide text-[#929c91] uppercase">Due date</p><p className="mt-1 text-sm font-medium text-[#36483a]">{dateLabel(selectedTask.dueDate)}</p></div><div><p className="text-[10px] font-semibold tracking-wide text-[#929c91] uppercase">Start date</p><p className="mt-1 text-sm font-medium text-[#36483a]">{dateLabel(selectedTask.startDate)}</p></div><div className="sm:col-span-2"><p className="text-[10px] font-semibold tracking-wide text-[#929c91] uppercase">Assignees</p><div className="mt-2 flex flex-wrap gap-2">{selectedTask.assignees.length ? selectedTask.assignees.map((id) => <span key={id} className="rounded-full bg-white px-3 py-1.5 text-xs text-[#526255]">{memberById.get(id)?.name ?? 'Workspace member'}</span>) : <span className="text-xs text-[#8c988d]">Unassigned</span>}</div></div></div>
                {actionError && <p role="alert" className="text-sm text-[#943d34]">{actionError}</p>}
                <div className="flex flex-wrap justify-between gap-2 border-t border-[#edf0e9] pt-4"><div>{canManage ? <button type="button" onClick={() => { setForm(toForm(selectedTask)); setFormError(''); setActionError(''); setIsEditing(true) }} className="rounded-full border border-[#dce3d9] px-4 py-2 text-sm font-medium text-[#536557]">Edit task</button> : selectedTask.assignees.includes(user?.id ?? '') ? <label className="text-xs font-medium text-[#647466]">Update status<select className={`${fieldClass} mt-1 min-w-40`} value={selectedTask.status} onChange={(event) => { void changeStatus(selectedTask, event.target.value as TaskStatus) }}>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label> : null}</div><div className="flex gap-2">{canManage && <button type="button" onClick={() => { void removeTask() }} className="rounded-full border border-[#efd4d0] px-4 py-2 text-sm font-medium text-[#943d34]">Delete</button>}<button type="button" onClick={() => { setSelectedTask(null); setIsEditing(false) }} className="rounded-full bg-[#005b32] px-4 py-2 text-sm font-semibold text-white">Done</button></div></div>
              </div>
            )}
          </section>
        </div>
      )}
    </section>
  )
}
