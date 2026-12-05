import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError, createMeetingNote, createTask, deleteMeetingNote, generateMeetingNotes, getMeetingNote, getMeetingNotes, linkMeetingNoteTask, updateMeetingNote, type MeetingNoteActionItem, type MeetingNoteDecision, type MeetingNotePoint, type MeetingNoteRecord, type MeetingNoteSaveInput, type ProjectSummary, type TaskPriority, type WorkspaceMemberSummary } from '../lib/api'

interface MeetingNotesProps {
  workspaceId: string
  initialNoteId?: string
  projects: ProjectSummary[]
  members: WorkspaceMemberSummary[]
  canCreateTasks: boolean
  onUnauthorized: () => void
}
interface Draft {
  source: 'workspace' | 'project'
  projectId: string | null
  title: string
  meetingDate: string | null
  overview: string
  discussionPoints: MeetingNotePoint[]
  decisions: MeetingNoteDecision[]
  actionItems: MeetingNoteActionItem[]
  unresolvedQuestions: MeetingNotePoint[]
  followUpTopics: MeetingNotePoint[]
  sourceMessageIds: string[]
}

function errorText(error: unknown) { return error instanceof ApiError ? error.message : 'Something went wrong. Check your connection and try again.' }
function draftFrom(value: Omit<MeetingNoteRecord, 'id' | 'workspaceId' | 'createdBy' | 'createdAt' | 'updatedAt'> | MeetingNoteRecord): Draft {
  return { source: value.source, projectId: value.projectId, title: value.title, meetingDate: value.meetingDate, overview: value.overview, discussionPoints: value.discussionPoints, decisions: value.decisions, actionItems: value.actionItems, unresolvedQuestions: value.unresolvedQuestions, followUpTopics: value.followUpTopics, sourceMessageIds: value.sourceMessageIds }
}
function savePayload(draft: Draft): MeetingNoteSaveInput {
  return { source: draft.source, projectId: draft.projectId, title: draft.title, meetingDate: draft.meetingDate, overview: draft.overview, discussionPoints: draft.discussionPoints, decisions: draft.decisions, actionItems: draft.actionItems, unresolvedQuestions: draft.unresolvedQuestions, followUpTopics: draft.followUpTopics, sourceMessageIds: draft.sourceMessageIds }
}

export function MeetingNotes({ workspaceId, initialNoteId, projects, members, canCreateTasks, onUnauthorized }: MeetingNotesProps) {
  const [source, setSource] = useState<'workspace' | 'project'>('workspace')
  const [projectId, setProjectId] = useState('')
  const [meetingTitle, setMeetingTitle] = useState('')
  const [meetingDate, setMeetingDate] = useState('')
  const [preview, setPreview] = useState(false)
  const [selectedNote, setSelectedNote] = useState<MeetingNoteRecord | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [history, setHistory] = useState<MeetingNoteRecord[]>([])
  const [taskProjects, setTaskProjects] = useState<Record<string, string>>({})
  const [creatingTaskId, setCreatingTaskId] = useState<string | null>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const activeProjectId = source === 'project' ? projectId : undefined
  const currentProject = useMemo(() => source === 'project' ? projects.find((project) => project.id === projectId) : undefined, [projects, projectId, source])

  const loadHistory = useCallback(async (signal: AbortSignal) => {
    try {
      const result = await getMeetingNotes(workspaceId, { ...(source === 'project' && projectId ? { source, projectId } : source === 'workspace' ? { source } : {}) }, signal)
      if (!signal.aborted) { setHistory(result.notes); setError('') }
    } catch (caught) {
      if (!signal.aborted) { setError(errorText(caught)); if (caught instanceof ApiError && caught.status === 401) onUnauthorized() }
    } finally { if (!signal.aborted) setIsLoading(false) }
  }, [workspaceId, source, projectId, onUnauthorized])

  const openNote = useCallback(async (id: string) => {
    setError('')
    try {
      const result = await getMeetingNote(workspaceId, id)
      setSelectedNote(result.note); setDraft(draftFrom(result.note)); setPreview(false)
    } catch (caught) { setError(errorText(caught)); if (caught instanceof ApiError && caught.status === 401) onUnauthorized() }
  }, [workspaceId, onUnauthorized])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => { void loadHistory(controller.signal) }, 0)
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [loadHistory])

  const generate = async () => {
    if (isGenerating || (source === 'project' && !projectId)) return
    setIsGenerating(true); setError('')
    try {
      const result = await generateMeetingNotes(workspaceId, { source, ...(activeProjectId ? { projectId: activeProjectId } : {}), ...(meetingTitle.trim() ? { title: meetingTitle.trim() } : {}), ...(meetingDate ? { meetingDate } : {}) })
      setDraft(draftFrom(result.notes)); setPreview(true); setSelectedNote(null)
    } catch (caught) { setError(errorText(caught)); if (caught instanceof ApiError && caught.status === 401) onUnauthorized() }
    finally { setIsGenerating(false) }
  }

  const save = async () => {
    if (!draft || isSaving) return
    if (!draft.title.trim() || !draft.overview.trim()) { setError('Add a meeting title and overview before saving.'); return }
    setIsSaving(true); setError('')
    try {
      if (preview || !selectedNote) {
        const result = await createMeetingNote(workspaceId, savePayload(draft))
        setSelectedNote(result.note); setDraft(draftFrom(result.note)); setPreview(false)
        setHistory((current) => [result.note, ...current.filter((note) => note.id !== result.note.id)].slice(0, 50))
      } else {
        const result = await updateMeetingNote(workspaceId, selectedNote.id, {
          title: draft.title, meetingDate: draft.meetingDate, overview: draft.overview,
          discussionPoints: draft.discussionPoints.map(({ id, text }) => ({ id, text })),
          decisions: draft.decisions.map(({ id, text }) => ({ id, text })),
          unresolvedQuestions: draft.unresolvedQuestions.map(({ id, text }) => ({ id, text })),
          followUpTopics: draft.followUpTopics.map(({ id, text }) => ({ id, text })),
          actionItems: draft.actionItems.map(({ id, title, description, assigneeId, dueDate, priority }) => ({ id, title, description, assigneeId, dueDate, priority })),
        })
        setSelectedNote(result.note); setDraft(draftFrom(result.note)); setHistory((current) => current.map((note) => note.id === result.note.id ? result.note : note))
      }
    } catch (caught) { setError(errorText(caught)); if (caught instanceof ApiError && caught.status === 401) onUnauthorized() }
    finally { setIsSaving(false) }
  }

  useEffect(() => {
    if (!initialNoteId) return
    let active = true
    void getMeetingNote(workspaceId, initialNoteId).then((result) => {
      if (!active) return
      setSelectedNote(result.note); setDraft(draftFrom(result.note)); setPreview(false)
    }).catch((caught: unknown) => {
      if (!active) return
      setError(errorText(caught))
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
    })
    return () => { active = false }
  }, [initialNoteId, workspaceId, onUnauthorized])

  const removeNote = async () => {
    if (!selectedNote || !window.confirm(`Delete “${selectedNote.title}”? This cannot be undone.`)) return
    try {
      await deleteMeetingNote(workspaceId, selectedNote.id)
      setHistory((current) => current.filter((note) => note.id !== selectedNote.id)); setSelectedNote(null); setDraft(null); setPreview(false)
    } catch (caught) { setError(errorText(caught)); if (caught instanceof ApiError && caught.status === 401) onUnauthorized() }
  }

  const createActionTask = async (item: MeetingNoteActionItem) => {
    if (!selectedNote || !canCreateTasks || creatingTaskId || item.taskId) return
    const savedItem = selectedNote.actionItems.find((saved) => saved.id === item.id)
    if (!savedItem || savedItem.title !== item.title || savedItem.description !== item.description || savedItem.assigneeId !== item.assigneeId || savedItem.dueDate !== item.dueDate || savedItem.priority !== item.priority) {
      setError('Save action item edits before approving task creation.')
      return
    }
    const selectedProjectId = taskProjects[item.id] ?? selectedNote.projectId ?? ''
    if (!selectedProjectId) { setError('Choose a project for this action item before creating a task.'); return }
    if (!projects.some((project) => project.id === selectedProjectId)) { setError('Choose a project in this workspace.'); return }
    setCreatingTaskId(item.id); setError('')
    try {
      const key = `meeting_note_${selectedNote.id}_${item.id}`
      const created = await createTask(selectedProjectId, {
        title: item.title, description: item.description,
        ...(item.assigneeId ? { assignees: [item.assigneeId] } : {}),
        ...(item.priority ? { priority: item.priority } : {}),
        ...(item.dueDate ? { dueDate: item.dueDate } : {}),
      }, key, workspaceId, `${selectedNote.id}_${item.id}`)
      if (!created.task) throw new Error('Task response did not include the created task.')
      const linked = await linkMeetingNoteTask(workspaceId, selectedNote.id, item.id, created.task.id)
      setSelectedNote(linked.note); setDraft(draftFrom(linked.note)); setHistory((current) => current.map((note) => note.id === linked.note.id ? linked.note : note))
    } catch (caught) { setError(errorText(caught)); if (caught instanceof ApiError && caught.status === 401) onUnauthorized() }
    finally { setCreatingTaskId(null) }
  }

  const updateDraft = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => current ? { ...current, [key]: value } : current)

  return <section className="rounded-[1.8rem] border border-[#e1e7dc] bg-[#fffefa] p-5 shadow-[0_16px_48px_rgba(35,55,39,0.045)] sm:p-8" aria-labelledby="meeting-notes-heading">
    <div className="flex flex-wrap items-start justify-between gap-4"><div><p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-[#66806b]">SyncSpace AI · conversation notes</p><h2 id="meeting-notes-heading" className="mt-1 text-xl font-semibold tracking-tight text-[#26382d]">Meeting notes &amp; action items</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-[#7b897c]">Extract notes from saved conversation messages. Review and edit before saving; action items never create tasks unless approved.</p></div></div>

    <div className="mt-5 grid gap-3 rounded-2xl bg-[#f6f8f3] p-4 sm:grid-cols-2 xl:grid-cols-4">
      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#687a6a]">Conversation<select value={source} onChange={(event) => { const next = event.target.value as 'workspace' | 'project'; setSource(next); setSelectedNote(null); setDraft(null); setPreview(false) }} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2.5 text-xs font-medium normal-case tracking-normal text-[#405646]"><option value="workspace">Workspace conversation</option><option value="project">Project conversation</option></select></label>
      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#687a6a]">Project{source === 'project' && <span className="text-[#b75a42]"> · required</span>}<select value={projectId} onChange={(event) => { setProjectId(event.target.value); setSelectedNote(null); setDraft(null); setPreview(false) }} disabled={source === 'workspace'} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2.5 text-xs font-medium normal-case tracking-normal text-[#405646] disabled:bg-[#f0f2ec]"><option value="">{source === 'workspace' ? 'Workspace conversation' : 'Choose a project'}</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#687a6a]">Meeting title <span className="font-normal normal-case text-[#95a091]">(optional)</span><input value={meetingTitle} onChange={(event) => setMeetingTitle(event.target.value)} maxLength={120} placeholder="Weekly planning" className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2.5 text-xs font-medium normal-case tracking-normal text-[#405646]" /></label>
      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#687a6a]">Meeting date <span className="font-normal normal-case text-[#95a091]">(optional)</span><input type="date" value={meetingDate} onChange={(event) => setMeetingDate(event.target.value)} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2 text-xs font-medium normal-case tracking-normal text-[#405646]" /></label>
      <div className="sm:col-span-2 xl:col-span-4"><button type="button" onClick={() => { void generate() }} disabled={isGenerating || (source === 'project' && !projectId)} className="rounded-full bg-[#005b32] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#004928] disabled:cursor-wait disabled:bg-[#91a896]">{isGenerating ? 'Analyzing conversation…' : 'Generate meeting notes'}</button><span className="ml-3 text-[10px] text-[#899488]">{currentProject ? `Only messages from ${currentProject.name} will be analyzed.` : 'Only messages from the selected conversation will be analyzed.'}</span></div>
    </div>

    {error && <div role="alert" className="mt-4 rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-4 py-3 text-xs text-[#943d34]">{error}</div>}
    {isGenerating && <div className="mt-4 flex items-center gap-2 rounded-xl bg-[#f7f8f3] px-4 py-3 text-xs text-[#718073]" role="status"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" />Reading recent messages and preparing grounded notes…</div>}

    <div className="mt-6 grid gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        {!draft ? <div className="rounded-2xl border border-dashed border-[#dfe6dc] bg-[#fafbf7] px-5 py-10 text-center"><p className="text-sm font-semibold text-[#405646]">Generate notes from a conversation</p><p className="mt-1 text-xs text-[#839083]">The assistant cites source messages and leaves unsupported details blank.</p></div> : <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[10px] font-semibold uppercase tracking-wide text-[#708171]">{preview ? 'Review generated notes' : 'Saved meeting notes'}</p>{selectedNote && <p className="mt-1 text-[10px] text-[#97a093]">Updated {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(selectedNote.updatedAt))}</p>}</div><div className="flex gap-2"><button type="button" onClick={() => { setSelectedNote(null); setDraft(null); setPreview(false) }} className="rounded-full border border-[#dfe6dc] px-3 py-2 text-[10px] font-semibold text-[#68786a]">Close</button>{selectedNote && <button type="button" onClick={() => { void removeNote() }} className="rounded-full border border-[#ead6d1] px-3 py-2 text-[10px] font-semibold text-[#944c40]">Delete note</button>}<button type="button" onClick={() => { void save() }} disabled={isSaving} className="rounded-full bg-[#005b32] px-4 py-2 text-[10px] font-semibold text-white disabled:opacity-60">{isSaving ? 'Saving…' : preview ? 'Save reviewed notes' : 'Save changes'}</button></div></div>
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#687a6a]">Title<input value={draft.title} maxLength={120} onChange={(event) => updateDraft('title', event.target.value)} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2.5 text-sm font-medium normal-case tracking-normal text-[#35463a]" /></label>
          <label className="block max-w-xs text-[10px] font-semibold uppercase tracking-wide text-[#687a6a]">Meeting date<input type="date" value={draft.meetingDate ?? ''} onChange={(event) => updateDraft('meetingDate', event.target.value || null)} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2.5 text-xs font-medium normal-case tracking-normal text-[#405646]" /></label>
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-[#687a6a]">Overview<textarea value={draft.overview} maxLength={2_000} rows={3} onChange={(event) => updateDraft('overview', event.target.value)} className="mt-1 block w-full resize-y rounded-lg border border-[#dfe6dc] bg-white px-3 py-2.5 text-sm font-normal normal-case leading-5 tracking-normal text-[#35463a]" /></label>

          <EditablePointSection title="Discussion points" items={draft.discussionPoints} onChange={(items) => updateDraft('discussionPoints', items)} />
          <EditableDecisionSection items={draft.decisions} onChange={(items) => updateDraft('decisions', items)} />
          <EditablePointSection title="Unresolved questions" items={draft.unresolvedQuestions} onChange={(items) => updateDraft('unresolvedQuestions', items)} allowAdd />
          <EditablePointSection title="Follow-up topics" items={draft.followUpTopics} onChange={(items) => updateDraft('followUpTopics', items)} allowAdd />

          <section className="rounded-xl border border-[#e7ece3] bg-white/80 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">Action items · review before creating tasks</h3><span className="text-[9px] text-[#95a091]">Suggestions only until approved</span></div>{draft.actionItems.length ? <ul className="mt-3 space-y-3">{draft.actionItems.map((item) => <li key={item.id} className="rounded-xl bg-[#fafbf7] p-3">
            <div className="grid gap-2 md:grid-cols-2"><label className="text-[9px] font-semibold uppercase tracking-wide text-[#788778]">Action title<input value={item.title} maxLength={150} disabled={Boolean(item.taskId)} onChange={(event) => updateDraft('actionItems', draft.actionItems.map((current) => current.id === item.id ? { ...current, title: event.target.value } : current))} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs font-medium normal-case tracking-normal text-[#35463a] disabled:bg-[#f0f2ec]" /></label>
              <label className="text-[9px] font-semibold uppercase tracking-wide text-[#788778]">Assignee<select value={item.assigneeId ?? ''} disabled={Boolean(item.taskId)} onChange={(event) => updateDraft('actionItems', draft.actionItems.map((current) => current.id === item.id ? { ...current, assigneeId: event.target.value || null, assigneeName: members.find((member) => member.user?.id === event.target.value)?.user?.name ?? null } : current))} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs font-medium normal-case tracking-normal text-[#35463a]"><option value="">Unassigned</option>{members.filter((member) => member.user).map((member) => <option key={member.user!.id} value={member.user!.id}>{member.user!.name}</option>)}</select></label>
              <label className="text-[9px] font-semibold uppercase tracking-wide text-[#788778]">Due date<input type="date" value={item.dueDate ?? ''} disabled={Boolean(item.taskId)} onChange={(event) => updateDraft('actionItems', draft.actionItems.map((current) => current.id === item.id ? { ...current, dueDate: event.target.value || null } : current))} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs font-medium normal-case tracking-normal text-[#35463a]" /></label>
              <label className="text-[9px] font-semibold uppercase tracking-wide text-[#788778]">Priority<select value={item.priority ?? ''} disabled={Boolean(item.taskId)} onChange={(event) => updateDraft('actionItems', draft.actionItems.map((current) => current.id === item.id ? { ...current, priority: (event.target.value || null) as TaskPriority | null } : current))} className="mt-1 block w-full rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs font-medium normal-case tracking-normal text-[#35463a]"><option value="">Default (medium)</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
              <label className="text-[9px] font-semibold uppercase tracking-wide text-[#788778] md:col-span-2">Description<textarea value={item.description} maxLength={1_000} rows={2} disabled={Boolean(item.taskId)} onChange={(event) => updateDraft('actionItems', draft.actionItems.map((current) => current.id === item.id ? { ...current, description: event.target.value } : current))} className="mt-1 block w-full resize-y rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs font-normal normal-case leading-5 tracking-normal text-[#435548]" /></label>
              {item.evidence && <p className="text-[10px] leading-4 text-[#68786a] md:col-span-2"><strong>Evidence:</strong> “{item.evidence}”</p>}
              {!preview && selectedNote && <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-2">{item.taskId ? <span className="text-[10px] font-semibold text-[#28633a]" role="status">Task created and linked · #{item.taskId.slice(-6)}</span> : <><label className="text-[9px] font-semibold uppercase tracking-wide text-[#788778]">Project<select value={taskProjects[item.id] ?? selectedNote.projectId ?? ''} onChange={(event) => setTaskProjects((current) => ({ ...current, [item.id]: event.target.value }))} className="ml-2 rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs font-medium normal-case tracking-normal text-[#35463a]"><option value="">Choose a project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label><button type="button" onClick={() => { void createActionTask(item) }} disabled={!canCreateTasks || creatingTaskId !== null || isSaving} className="rounded-full bg-[#005b32] px-3.5 py-2 text-[10px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{creatingTaskId === item.id ? 'Creating task…' : 'Approve & create task'}</button></>}</div>}
            </div></li>)}</ul> : <p className="mt-2 text-xs text-[#899488]">No explicit action items were identified.</p>}</section>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] leading-4 text-[#929d91]"><span>{draft.sourceMessageIds.length} source messages{preview && !draft.sourceMessageIds.length ? '' : ' cited'} · factual claims include message evidence.</span>{preview && <span>Generated notes are not saved until you select Save reviewed notes.</span>}</div>
        </div>}
      </div>

      <aside className="rounded-2xl border border-[#e7ece3] bg-[#fafbf7] p-4" aria-labelledby="meeting-notes-history"><div className="flex items-center justify-between gap-2"><h3 id="meeting-notes-history" className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">Saved notes</h3><button type="button" onClick={() => { setIsLoading(true); const controller = new AbortController(); void loadHistory(controller.signal) }} className="text-[10px] font-semibold text-[#005b32]">Refresh</button></div>{isLoading ? <p className="mt-3 text-xs text-[#899488]" role="status">Loading history…</p> : history.length ? <ul className="mt-3 space-y-2">{history.map((note) => <li key={note.id}><button type="button" onClick={() => { void openNote(note.id) }} className={`w-full rounded-xl border px-3 py-3 text-left transition ${selectedNote?.id === note.id ? 'border-[#a9c1a9] bg-white' : 'border-transparent bg-white/60 hover:border-[#dce6d9]'}`}><span className="block truncate text-xs font-semibold text-[#35463a]">{note.title}</span><span className="mt-1 block text-[9px] text-[#899488]">{note.source === 'project' ? projects.find((project) => project.id === note.projectId)?.name ?? 'Project conversation' : 'Workspace conversation'} · {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(note.meetingDate ?? note.createdAt))}</span></button></li>)}</ul> : <p className="mt-3 text-xs leading-5 text-[#899488]">No saved notes yet. Generate and save notes to build history.</p>}</aside>
    </div>
  </section>
}

function EditablePointSection({ title, items, onChange, allowAdd = false }: { title: string; items: MeetingNotePoint[]; onChange: (value: MeetingNotePoint[]) => void; allowAdd?: boolean }) {
  return <section className="rounded-xl border border-[#e7ece3] bg-white/80 p-4"><div className="flex items-center justify-between gap-2"><h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">{title}</h3>{allowAdd && <button type="button" onClick={() => onChange([...items, { id: crypto.randomUUID(), text: '', evidence: '', sourceMessageIds: [] }])} className="text-[10px] font-semibold text-[#005b32]">Add question</button>}</div>{items.length ? <ul className="mt-2 space-y-2">{items.map((item) => <li key={item.id} className="rounded-lg bg-[#fafbf7] p-2.5"><div className="flex items-start gap-2"><textarea value={item.text} maxLength={500} rows={2} onChange={(event) => onChange(items.map((current) => current.id === item.id ? { ...current, text: event.target.value } : current))} className="min-w-0 flex-1 resize-y rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs leading-5 text-[#35463a]" />{allowAdd && <button type="button" aria-label="Remove question" onClick={() => onChange(items.filter((current) => current.id !== item.id))} className="rounded-full px-2 py-1 text-xs text-[#944c40]">×</button>}</div>{item.evidence && <p className="mt-1.5 text-[9px] leading-4 text-[#889587]">Evidence: “{item.evidence}” · {item.sourceMessageIds.map((id) => `#${id.slice(-6)}`).join(', ')}</p>}</li>)}</ul> : <p className="mt-2 text-xs text-[#899488]">No supported items found.</p>}</section>
}

function EditableDecisionSection({ items, onChange }: { items: MeetingNoteDecision[]; onChange: (value: MeetingNoteDecision[]) => void }) {
  return <section className="rounded-xl border border-[#e7ece3] bg-white/80 p-4"><h3 className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">Decisions</h3>{items.length ? <ul className="mt-2 space-y-2">{items.map((item) => <li key={item.id} className="rounded-lg bg-[#fafbf7] p-2.5"><div className="flex items-start gap-2"><textarea value={item.text} maxLength={500} rows={2} onChange={(event) => onChange(items.map((current) => current.id === item.id ? { ...current, text: event.target.value } : current))} className="min-w-0 flex-1 resize-y rounded-lg border border-[#dfe6dc] bg-white px-2.5 py-2 text-xs leading-5 text-[#35463a]" /><span className={`shrink-0 rounded-full px-2 py-1 text-[9px] font-semibold ${item.kind === 'confirmed' ? 'bg-[#eaf5e8] text-[#28633a]' : 'bg-[#fff4dc] text-[#8a651d]'}`}>{item.kind === 'confirmed' ? 'Confirmed' : 'Proposed'}</span></div><p className="mt-1.5 text-[9px] leading-4 text-[#889587]">Evidence: “{item.evidence}” · {item.sourceMessageIds.map((id) => `#${id.slice(-6)}`).join(', ')}</p></li>)}</ul> : <p className="mt-2 text-xs text-[#899488]">No confirmed decisions or supported proposals found.</p>}</section>
}
