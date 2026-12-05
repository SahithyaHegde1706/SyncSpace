import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  ApiError,
  createTask,
  createWorkspaceAIConversation,
  deleteWorkspaceAIConversation,
  getWorkspaceAIConversation,
  getWorkspaceAIConversations,
  sendWorkspaceAIMessage,
  suggestWorkspaceConversationTasks,
  summarizeWorkspaceAIConversation,
  type WorkspaceAIConversation,
  type WorkspaceAIMessage,
  type WorkspaceAITaskSuggestion,
  type ProjectSummary,
  type TaskPriority,
  type TaskSummary,
  type WorkspaceMemberSummary,
} from '../lib/api'

interface WorkspaceAIChatProps {
  workspaceId: string
  workspaceName: string
  projects: ProjectSummary[]
  members: WorkspaceMemberSummary[]
  canCreateTasks: boolean
  onUnauthorized: () => void
}

interface TaskSuggestionDraft {
  title: string
  description: string
  priority: TaskPriority | ''
  assigneeId: string
  dueDate: string
  projectId: string
}

interface LocalMessage extends WorkspaceAIMessage {
  clientMessageId?: string
}

interface FailedRequest {
  conversationId: string
  message: string
  clientMessageId: string
  retryable: boolean
}

const suggestedPrompts = [
  'Help me plan my work this week.',
  'Suggest ways to improve team productivity.',
  'Help me break down a project into milestones.',
  'Brainstorm ideas for our next project.',
]

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return 'Unable to reach the assistant. Check your connection and try again.'
}

export function WorkspaceAIChat({ workspaceId, workspaceName, projects, members, canCreateTasks, onUnauthorized }: WorkspaceAIChatProps) {
  const [conversations, setConversations] = useState<WorkspaceAIConversation[]>([])
  const [conversationWorkspaceId, setConversationWorkspaceId] = useState<string | null>(null)
  const [hasOlderConversations, setHasOlderConversations] = useState(false)
  const [olderConversationCursor, setOlderConversationCursor] = useState<string | null>(null)
  const [isLoadingOlderConversations, setIsLoadingOlderConversations] = useState(false)
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<LocalMessage[]>([])
  const [draft, setDraft] = useState('')
  const [isLoadingConversations, setIsLoadingConversations] = useState(true)
  const [isLoadingMessages, setIsLoadingMessages] = useState(false)
  const [hasOlderMessages, setHasOlderMessages] = useState(false)
  const [olderMessageCursor, setOlderMessageCursor] = useState<string | null>(null)
  const [isLoadingOlderMessages, setIsLoadingOlderMessages] = useState(false)
  const [isCreatingConversation, setIsCreatingConversation] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const [error, setError] = useState('')
  const [failedRequest, setFailedRequest] = useState<FailedRequest | null>(null)
  const [retryLoad, setRetryLoad] = useState<'conversations' | 'messages' | null>(null)
  const [conversationLoadAttempt, setConversationLoadAttempt] = useState(0)
  const [messageLoadAttempt, setMessageLoadAttempt] = useState(0)
  const [model, setModel] = useState<string | null>(null)
  const [summarizingConversationId, setSummarizingConversationId] = useState<string | null>(null)
  const [summaryError, setSummaryError] = useState('')
  const [summaryErrorConversationId, setSummaryErrorConversationId] = useState<string | null>(null)
  const [summaryRetryable, setSummaryRetryable] = useState(false)
  const [taskSource, setTaskSource] = useState('workspace')
  const [taskSuggestions, setTaskSuggestions] = useState<WorkspaceAITaskSuggestion[]>([])
  const [taskSuggestionMeta, setTaskSuggestionMeta] = useState<{ analyzedMessageCount: number; totalMessageCount: number; isPartial: boolean } | null>(null)
  const [taskSuggestionError, setTaskSuggestionError] = useState('')
  const [taskSuggestionRetryable, setTaskSuggestionRetryable] = useState(false)
  const [isGeneratingTaskSuggestions, setIsGeneratingTaskSuggestions] = useState(false)
  const [taskSuggestionDrafts, setTaskSuggestionDrafts] = useState<Record<string, TaskSuggestionDraft>>({})
  const [dismissedSuggestionIds, setDismissedSuggestionIds] = useState<string[]>([])
  const [createdSuggestionTasks, setCreatedSuggestionTasks] = useState<Record<string, TaskSummary>>({})
  const [acceptingSuggestionId, setAcceptingSuggestionId] = useState<string | null>(null)
  const submitting = useRef(false)
  const skipLoadConversationId = useRef<string | null>(null)
  const shouldScrollToBottom = useRef(true)
  const endOfMessages = useRef<HTMLDivElement>(null)
  const activeConversation = conversationWorkspaceId === workspaceId
    ? conversations.find((conversation) => conversation.id === activeConversationId) ?? null
    : null
  const activeSummary = activeConversation?.summary
  const activeSummaryError = summaryErrorConversationId === activeConversationId ? summaryError : ''

  useEffect(() => {
    const controller = new AbortController()
    void getWorkspaceAIConversations(workspaceId, { signal: controller.signal })
      .then((result) => {
        setConversationWorkspaceId(workspaceId)
        setConversations(result.conversations)
        setHasOlderConversations(result.pagination?.hasMore ?? false)
        setOlderConversationCursor(result.pagination?.nextBefore ?? null)
        if (result.conversations[0]) setIsLoadingMessages(true)
        setActiveConversationId((current) => current && result.conversations.some((item) => item.id === current) ? current : result.conversations[0]?.id ?? null)
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
        setRetryLoad('conversations')
        setError(getErrorMessage(caught))
      })
      .finally(() => { if (!controller.signal.aborted) setIsLoadingConversations(false) })
    return () => controller.abort()
  }, [workspaceId, onUnauthorized, conversationLoadAttempt])

  useEffect(() => {
    if (!activeConversationId) return
    if (skipLoadConversationId.current === activeConversationId) {
      skipLoadConversationId.current = null
      setHasOlderMessages(false)
      setOlderMessageCursor(null)
      setIsLoadingMessages(false)
      return
    }
    const controller = new AbortController()
    setMessages([])
    setIsLoadingMessages(true)
    setError('')
    setFailedRequest(null)
    void getWorkspaceAIConversation(workspaceId, activeConversationId, { signal: controller.signal })
      .then((result) => {
        setRetryLoad(null)
        shouldScrollToBottom.current = true
        setMessages(result.messages ?? [])
        setConversations((current) => current.map((item) => item.id === result.conversation.id ? result.conversation : item))
        setHasOlderMessages(result.pagination?.hasMore ?? false)
        setOlderMessageCursor(result.pagination?.nextBefore ?? null)
      })
      .catch((caught: unknown) => {
        if (caught instanceof DOMException && caught.name === 'AbortError') return
        if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
        setRetryLoad('messages')
        setError(getErrorMessage(caught))
      })
      .finally(() => { if (!controller.signal.aborted) setIsLoadingMessages(false) })
    return () => controller.abort()
  }, [workspaceId, activeConversationId, onUnauthorized, messageLoadAttempt])

  useEffect(() => {
    if (shouldScrollToBottom.current) {
      endOfMessages.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
      shouldScrollToBottom.current = false
    }
  }, [messages, isSending])

  const startConversation = useCallback(async (allowWhileSending = false) => {
    if (isCreatingConversation || isLoadingConversations || (isSending && !allowWhileSending)) return null
    setIsCreatingConversation(true)
    setError('')
    setRetryLoad(null)
    try {
      const result = await createWorkspaceAIConversation(workspaceId)
      setRetryLoad(null)
      setConversationWorkspaceId(workspaceId)
      setConversations((current) => [result.conversation, ...current.filter((item) => item.id !== result.conversation.id)])
      skipLoadConversationId.current = result.conversation.id
      setActiveConversationId(result.conversation.id)
      setSummaryError('')
      setMessages([])
      setHasOlderMessages(false)
      setOlderMessageCursor(null)
      setModel(null)
      return result.conversation.id
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setError(getErrorMessage(caught))
      return null
    } finally {
      setIsCreatingConversation(false)
    }
  }, [isCreatingConversation, isLoadingConversations, isSending, onUnauthorized, workspaceId])

  const sendMessage = async (rawMessage: string, retry?: FailedRequest) => {
    const message = rawMessage.trim()
    if (!message || submitting.current || isLoadingMessages || isLoadingConversations) return

    submitting.current = true
    setIsSending(true)
    setError('')
    setRetryLoad(null)
    const clientMessageId = retry?.clientMessageId ?? crypto.randomUUID()
    let conversationId = retry?.conversationId ?? activeConversationId
    if (!conversationId) conversationId = await startConversation(true) ?? null
    if (!conversationId) {
      submitting.current = false
      setIsSending(false)
      return
    }

    if (!retry) {
      setFailedRequest(null)
      setDraft('')
      shouldScrollToBottom.current = true
      setMessages((current) => [...current, {
        id: `pending-${clientMessageId}`,
        role: 'user',
        content: message,
        createdAt: new Date().toISOString(),
        clientMessageId,
      }])
    }

    try {
      const result = await sendWorkspaceAIMessage(workspaceId, conversationId, message, clientMessageId)
      shouldScrollToBottom.current = true
      setMessages((current) => [
        ...current.filter((item) => item.clientMessageId !== clientMessageId),
        result.userMessage,
        result.assistantMessage,
      ])
      setConversations((current) => {
        const updated = current.find((item) => item.id === conversationId)
        if (!updated) return current
        const next = { ...updated, ...(result.conversation ?? {}), lastMessageAt: result.assistantMessage.createdAt }
        return [next, ...current.filter((item) => item.id !== conversationId)].sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt))
      })
      setModel(result.model ?? null)
      setFailedRequest(null)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setError(getErrorMessage(caught))
      setFailedRequest({ conversationId, message, clientMessageId, retryable: !(caught instanceof ApiError) || caught.retryable })
    } finally {
      submitting.current = false
      setIsSending(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void sendMessage(draft)
  }

  const summarizeConversation = async (conversationId: string) => {
    if (summarizingConversationId) return
    setSummarizingConversationId(conversationId)
    setSummaryError('')
    setSummaryRetryable(false)
    setSummaryErrorConversationId(null)
    try {
      const result = await summarizeWorkspaceAIConversation(workspaceId, conversationId)
      setConversations((current) => current.map((item) => item.id === conversationId ? result.conversation : item))
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setSummaryError(getErrorMessage(caught))
      setSummaryRetryable(!(caught instanceof ApiError) || caught.retryable)
      setSummaryErrorConversationId(conversationId)
    } finally {
      setSummarizingConversationId(null)
    }
  }

  const generateTaskSuggestions = async () => {
    if (isGeneratingTaskSuggestions || !taskSource) return
    setIsGeneratingTaskSuggestions(true)
    setTaskSuggestionError('')
    setTaskSuggestionRetryable(false)
    try {
      const response = taskSource === 'workspace'
        ? await suggestWorkspaceConversationTasks(workspaceId, { source: 'workspace' })
        : await suggestWorkspaceConversationTasks(workspaceId, { source: 'project', projectId: taskSource.slice('project:'.length) })
      setTaskSuggestions(response.suggestions)
      setTaskSuggestionMeta({ analyzedMessageCount: response.analyzedMessageCount, totalMessageCount: response.totalMessageCount, isPartial: response.isPartial })
      setDismissedSuggestionIds([])
      setCreatedSuggestionTasks({})
      const sourceProjectId = response.projectId ?? (taskSource.startsWith('project:') ? taskSource.slice('project:'.length) : '')
      setTaskSuggestionDrafts(Object.fromEntries(response.suggestions.map((suggestion) => [suggestion.id, {
        title: suggestion.title,
        description: suggestion.description,
        priority: suggestion.priority ?? '',
        assigneeId: suggestion.assigneeId ?? '',
        dueDate: suggestion.dueDate ?? '',
        projectId: suggestion.relatedProjectId ?? sourceProjectId,
      }])))
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setTaskSuggestionError(getErrorMessage(caught))
      setTaskSuggestionRetryable(!(caught instanceof ApiError) || caught.retryable)
    } finally {
      setIsGeneratingTaskSuggestions(false)
    }
  }

  const updateTaskSuggestionDraft = (suggestionId: string, patch: Partial<TaskSuggestionDraft>) => {
    setTaskSuggestionDrafts((current) => ({ ...current, [suggestionId]: { ...current[suggestionId], ...patch } }))
  }

  const acceptTaskSuggestion = async (suggestion: WorkspaceAITaskSuggestion) => {
    if (acceptingSuggestionId || createdSuggestionTasks[suggestion.id]) return
    const draft = taskSuggestionDrafts[suggestion.id]
    if (!draft?.projectId || !draft.title.trim()) {
      setTaskSuggestionError('Choose a project and enter a task title before creating the task.')
      return
    }
    if (!canCreateTasks) {
      setTaskSuggestionError('Only workspace owners and admins can create tasks.')
      return
    }
    setAcceptingSuggestionId(suggestion.id)
    setTaskSuggestionRetryable(false)
    setTaskSuggestionError('')
    try {
      const result = await createTask(draft.projectId, {
        title: draft.title.trim(),
        description: draft.description.trim(),
        assignees: draft.assigneeId ? [draft.assigneeId] : [],
        status: 'todo',
        priority: draft.priority || 'medium',
        ...(draft.dueDate ? { dueDate: draft.dueDate } : {}),
      }, suggestion.id, workspaceId)
      setCreatedSuggestionTasks((current) => ({ ...current, [suggestion.id]: result.task }))
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setTaskSuggestionError(getErrorMessage(caught))
    } finally {
      setAcceptingSuggestionId(null)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void sendMessage(draft)
    }
  }

  const selectConversation = (conversationId: string) => {
    if (isSending || isCreatingConversation || conversationId === activeConversationId) return
    setMessages([])
    setHasOlderMessages(false)
    setOlderMessageCursor(null)
    setIsLoadingMessages(true)
    setActiveConversationId(conversationId)
    setSummaryError('')
    setError('')
    setRetryLoad(null)
    setModel(null)
  }

  const loadOlderMessages = async () => {
    if (!activeConversationId || !olderMessageCursor || isLoadingOlderMessages) return
    setIsLoadingOlderMessages(true)
    setError('')
    try {
      const result = await getWorkspaceAIConversation(workspaceId, activeConversationId, { before: olderMessageCursor })
      shouldScrollToBottom.current = false
      setMessages((current) => [...(result.messages ?? []), ...current])
      setHasOlderMessages(result.pagination?.hasMore ?? false)
      setOlderMessageCursor(result.pagination?.nextBefore ?? null)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setRetryLoad('messages')
      setError(getErrorMessage(caught))
    } finally {
      setIsLoadingOlderMessages(false)
    }
  }

  const loadOlderConversations = async () => {
    if (!olderConversationCursor || isLoadingOlderConversations) return
    setIsLoadingOlderConversations(true)
    setError('')
    try {
      const result = await getWorkspaceAIConversations(workspaceId, { before: olderConversationCursor })
      setConversations((current) => {
        const existingIds = new Set(current.map((item) => item.id))
        return [...current, ...result.conversations.filter((item) => !existingIds.has(item.id))]
      })
      setHasOlderConversations(result.pagination?.hasMore ?? false)
      setOlderConversationCursor(result.pagination?.nextBefore ?? null)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setRetryLoad('conversations')
      setError(getErrorMessage(caught))
    } finally {
      setIsLoadingOlderConversations(false)
    }
  }

  const deleteConversation = async (conversation: WorkspaceAIConversation) => {
    if (isSending || isCreatingConversation || !window.confirm(`Delete “${conversation.title}” and its messages? This cannot be undone.`)) return
    setError('')
    setRetryLoad(null)
    try {
      await deleteWorkspaceAIConversation(workspaceId, conversation.id)
      const remaining = conversations.filter((item) => item.id !== conversation.id)
      setConversations(remaining)
      if (activeConversationId === conversation.id) {
        setActiveConversationId(remaining[0]?.id ?? null)
        setMessages([])
        setHasOlderMessages(false)
        setOlderMessageCursor(null)
        setIsLoadingMessages(remaining.length > 0)
      }
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      setError(getErrorMessage(caught))
    }
  }

  const startFromPrompt = (prompt: string) => {
    void sendMessage(prompt)
  }

  return (
    <section className="overflow-hidden rounded-[1.8rem] border border-[#e1e7dc] bg-[#fffefa] shadow-[0_16px_48px_rgba(35,55,39,0.045)]" aria-label={`AI assistant for ${workspaceName}`}>
      <header className="flex items-center gap-3 border-b border-[#e8ece5] px-4 py-4 sm:px-6">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#eaf0e7] text-lg text-[#005b32]" aria-hidden="true">✦</div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-[#26382d]">SyncSpace AI</h2>
          <p className="truncate text-xs text-[#879286]">Workspace-aware assistant · {workspaceName}</p>
        </div>
        {model && <span className="hidden rounded-full bg-[#f3f5f0] px-2.5 py-1 text-[10px] text-[#869184] sm:inline">{model}</span>}
      </header>

      <div className="flex min-h-[540px] flex-col md:min-h-[600px] md:flex-row">
        <aside className="flex w-full shrink-0 flex-col border-b border-[#e8ece5] bg-[#fcfcf8] md:w-64 md:border-b-0 md:border-r" aria-label="AI conversation history">
          <div className="flex items-center justify-between gap-2 px-3 py-3">
            <h3 className="text-xs font-semibold text-[#435548]">Your conversations</h3>
            <button type="button" onClick={() => { void startConversation() }} disabled={isCreatingConversation || isLoadingConversations || isSending} className="rounded-full bg-[#005b32] px-3 py-2 text-[11px] font-semibold text-white hover:bg-[#004928] disabled:opacity-50">{isCreatingConversation ? 'Starting…' : 'New chat'}</button>
          </div>
          <div className="max-h-36 space-y-1 overflow-y-auto px-2 pb-3 md:max-h-[490px] md:flex-1">
            {isLoadingConversations ? (
              <p className="px-2 py-3 text-xs text-[#849184]" role="status">Loading conversations…</p>
            ) : conversations.length === 0 ? (
              <p className="px-2 py-3 text-xs leading-5 text-[#849184]">Your saved conversations will appear here.</p>
            ) : conversations.map((conversation) => (
              <div key={conversation.id} className={`group flex items-center gap-1 rounded-xl ${conversation.id === activeConversationId ? 'bg-[#eaf0e7]' : 'hover:bg-white'}`}>
                <button type="button" onClick={() => selectConversation(conversation.id)} disabled={isSending || isCreatingConversation} className="min-w-0 flex-1 rounded-xl px-3 py-2.5 text-left disabled:opacity-70">
                  <span className={`block truncate text-xs font-medium ${conversation.id === activeConversationId ? 'text-[#005b32]' : 'text-[#526356]'}`}>{conversation.title}</span>
                  <span className="mt-1 block text-[10px] text-[#9aa398]">{new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(conversation.lastMessageAt))}</span>
                </button>
                <button type="button" aria-label={`Delete ${conversation.title}`} title="Delete conversation" onClick={() => { void deleteConversation(conversation) }} disabled={isSending || isCreatingConversation} className="mr-1 rounded-lg px-2 py-2 text-xs text-[#a17870] opacity-100 hover:bg-[#fff5f3] md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 disabled:opacity-40">×</button>
              </div>
            ))}
          </div>
          {hasOlderConversations && <div className="px-3 pb-3"><button type="button" onClick={() => { void loadOlderConversations() }} disabled={isLoadingOlderConversations} className="w-full rounded-lg border border-[#e3e9df] bg-white px-3 py-2 text-[10px] font-semibold text-[#718073] hover:bg-[#f8faf6] disabled:opacity-60">{isLoadingOlderConversations ? 'Loading…' : 'Load older conversations'}</button></div>}
        </aside>

        <div className="flex min-h-[460px] min-w-0 flex-1 flex-col">
          <div className="flex min-h-12 items-center justify-between gap-3 border-b border-[#edf0e9] px-4 py-2 sm:px-6">
            <h3 className="truncate text-xs font-semibold text-[#435548]">{activeConversation?.title ?? 'New conversation'}</h3>
            <span className="shrink-0 text-[10px] text-[#9aa398]">Private to you</span>
          </div>

          {activeConversationId && <section className="border-b border-[#edf0e9] bg-[#fbfcf8] px-4 py-3 sm:px-6" aria-label="Conversation summary">
            <div className="mx-auto max-w-3xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-[#435548]">Conversation summary</h4>
                  {activeSummary && <p className="mt-0.5 text-[10px] text-[#899488]">{activeSummary.isStale ? 'Outdated · new messages were added' : `Updated ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(activeSummary.generatedAt))}`}{activeSummary.isPartial ? ` · Covers ${activeSummary.summarizedMessageCount} of ${activeSummary.totalMessageCount} messages` : ''}</p>}
                </div>
                <button type="button" onClick={() => { void summarizeConversation(activeConversationId) }} disabled={Boolean(summarizingConversationId) || isSending || isLoadingMessages} className="rounded-full border border-[#cfdbcd] bg-white px-3 py-2 text-[11px] font-semibold text-[#316144] hover:bg-[#f3f7f0] disabled:cursor-wait disabled:opacity-55">
                  {summarizingConversationId === activeConversationId ? 'Summarizing…' : activeSummary ? 'Regenerate summary' : 'Summarize conversation'}
                </button>
              </div>
              {activeSummaryError && <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#efd4d0] bg-[#fff5f3] px-3 py-2 text-xs text-[#943d34]" role="alert"><span>{activeSummaryError}</span>{summaryRetryable && <button type="button" onClick={() => { void summarizeConversation(activeConversationId) }} disabled={Boolean(summarizingConversationId)} className="font-semibold underline disabled:opacity-50">Retry</button>}</div>}
              {activeSummary ? <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                <div className="sm:col-span-2"><SummarySection title="Overview" content={activeSummary.overview} /></div>
                <SummarySection title="Key discussion points" content={activeSummary.keyDiscussionPoints} />
                <SummarySection title="Decisions made" content={activeSummary.decisionsMade} empty="No confirmed decisions were made." />
                <SummarySection title="Action items explicitly mentioned" content={activeSummary.actionItems} empty="No action items were explicitly mentioned." />
                <SummarySection title="Unresolved questions" content={activeSummary.unresolvedQuestions} empty="No unresolved questions were identified." />
                <div className="sm:col-span-2"><SummarySection title="Important context" content={activeSummary.importantContext} /></div>
              </div> : !activeSummaryError && <p className="mt-2 text-[11px] leading-5 text-[#849184]">No summary yet. Generate one to review the topics, decisions, and next steps explicitly discussed here.</p>}
            </div>
          </section>}

          <section className="border-b border-[#edf0e9] bg-[#fffefa] px-4 py-4 sm:px-6" aria-label="Smart task suggestions">
            <div className="mx-auto max-w-3xl">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h4 className="text-xs font-semibold text-[#435548]">Smart task suggestions</h4>
                  <p className="mt-1 text-[11px] leading-5 text-[#849184]">Review ideas from a discussion. Nothing is created until you approve it.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor="task-suggestion-source">Conversation to analyze</label>
                  <select id="task-suggestion-source" value={taskSource} onChange={(event) => setTaskSource(event.target.value)} disabled={isGeneratingTaskSuggestions || acceptingSuggestionId !== null} className="max-w-48 rounded-xl border border-[#dfe6dc] bg-white px-3 py-2 text-xs text-[#405646]">
                    <option value="workspace">Workspace discussion</option>
                    {projects.map((project) => <option key={project.id} value={`project:${project.id}`}>{project.name} discussion</option>)}
                  </select>
                  <button type="button" onClick={() => { void generateTaskSuggestions() }} disabled={isGeneratingTaskSuggestions || acceptingSuggestionId !== null} className="rounded-full bg-[#005b32] px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-[#004928] disabled:opacity-55">{isGeneratingTaskSuggestions ? 'Analyzing…' : 'Find task suggestions'}</button>
                </div>
              </div>
              {taskSuggestionMeta && <p className="mt-2 text-[10px] text-[#899488]">Analyzed {taskSuggestionMeta.analyzedMessageCount} of {taskSuggestionMeta.totalMessageCount} messages{taskSuggestionMeta.isPartial ? ' · recent messages only' : ''}</p>}
              {taskSuggestionError && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#efd4d0] bg-[#fff5f3] px-3 py-2 text-xs text-[#943d34]" role="alert"><span>{taskSuggestionError}</span>{taskSuggestionRetryable && <button type="button" onClick={() => { void generateTaskSuggestions() }} disabled={isGeneratingTaskSuggestions} className="font-semibold underline disabled:opacity-50">Retry analysis</button>}</div>}
              {taskSuggestionMeta && taskSuggestions.length === 0 && !taskSuggestionError && <p className="mt-3 rounded-xl border border-dashed border-[#dce5d9] bg-[#fbfcf8] px-4 py-4 text-center text-xs leading-5 text-[#7d8a7e]">No actionable tasks were found in this discussion.</p>}
              <div className="mt-3 space-y-3">
                {taskSuggestions.filter((suggestion) => !dismissedSuggestionIds.includes(suggestion.id)).map((suggestion) => {
                  const draft = taskSuggestionDrafts[suggestion.id]
                  const createdTask = createdSuggestionTasks[suggestion.id]
                  if (!draft) return null
                  return <article key={suggestion.id} className="rounded-2xl border border-[#e2e9df] bg-[#fbfcf8] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2"><span className="rounded-full bg-[#eaf0e7] px-2.5 py-1 text-[10px] font-semibold text-[#42674a]">{suggestion.basis === 'explicit' ? 'Explicit action' : 'Inferred work'}</span><span className="text-[10px] text-[#889488]">{suggestion.sourceMessageIds.length} source {suggestion.sourceMessageIds.length === 1 ? 'message' : 'messages'}</span></div>
                      {!createdTask && <button type="button" onClick={() => setDismissedSuggestionIds((current) => [...current, suggestion.id])} disabled={acceptingSuggestionId === suggestion.id} className="text-[11px] font-semibold text-[#8b6a62] underline disabled:opacity-50">Dismiss</button>}
                    </div>
                    <label className="mt-3 block text-[10px] font-semibold uppercase tracking-wide text-[#718073]">Task title
                      <input value={draft.title} maxLength={150} onChange={(event) => updateTaskSuggestionDraft(suggestion.id, { title: event.target.value })} disabled={Boolean(createdTask) || acceptingSuggestionId === suggestion.id} className="mt-1 w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2 text-sm font-medium normal-case tracking-normal text-[#344638]" />
                    </label>
                    <div className="mt-3 grid gap-3 md:grid-cols-2">
                      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#718073] md:col-span-2">Description
                        <textarea value={draft.description} maxLength={3000} rows={3} onChange={(event) => updateTaskSuggestionDraft(suggestion.id, { description: event.target.value })} disabled={Boolean(createdTask) || acceptingSuggestionId === suggestion.id} className="mt-1 w-full resize-y rounded-lg border border-[#dfe6dc] bg-white px-3 py-2 text-xs font-normal normal-case leading-5 tracking-normal text-[#435548]" />
                      </label>
                      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#718073]">Project
                        <select value={draft.projectId} onChange={(event) => updateTaskSuggestionDraft(suggestion.id, { projectId: event.target.value })} disabled={Boolean(createdTask) || acceptingSuggestionId === suggestion.id} className="mt-1 w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2 text-xs font-normal normal-case tracking-normal text-[#435548]"><option value="">Choose a project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>
                      </label>
                      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#718073]">Assignee
                        <select value={draft.assigneeId} onChange={(event) => updateTaskSuggestionDraft(suggestion.id, { assigneeId: event.target.value })} disabled={Boolean(createdTask) || acceptingSuggestionId === suggestion.id} className="mt-1 w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2 text-xs font-normal normal-case tracking-normal text-[#435548]"><option value="">Unassigned</option>{members.filter((member) => member.user).map((member) => <option key={member.user!.id} value={member.user!.id}>{member.user!.name}</option>)}</select>
                      </label>
                      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#718073]">Priority
                        <select value={draft.priority} onChange={(event) => updateTaskSuggestionDraft(suggestion.id, { priority: event.target.value as TaskPriority | '' })} disabled={Boolean(createdTask) || acceptingSuggestionId === suggestion.id} className="mt-1 w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2 text-xs font-normal normal-case tracking-normal text-[#435548]"><option value="">No priority suggested (task default: medium)</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select>
                      </label>
                      <label className="text-[10px] font-semibold uppercase tracking-wide text-[#718073]">Due date
                        <input type="date" value={draft.dueDate} onChange={(event) => updateTaskSuggestionDraft(suggestion.id, { dueDate: event.target.value })} disabled={Boolean(createdTask) || acceptingSuggestionId === suggestion.id} className="mt-1 w-full rounded-lg border border-[#dfe6dc] bg-white px-3 py-2 text-xs font-normal normal-case tracking-normal text-[#435548]" />
                      </label>
                    </div>
                    <div className="mt-3 rounded-xl border border-[#e7ece3] bg-white px-3 py-2.5 text-xs leading-5 text-[#56685a]">
                      <p><span className="font-semibold text-[#405646]">Why:</span> {suggestion.reason}</p>
                      <p className="mt-1"><span className="font-semibold text-[#405646]">Evidence:</span> “{suggestion.evidence}”</p>
                      <p className="mt-1 break-all text-[10px] text-[#899488]">Source message IDs: {suggestion.sourceMessageIds.map((id) => <code key={id} className="mr-1">{id}</code>)}</p>
                    </div>
                    {createdTask ? <p className="mt-3 rounded-lg bg-[#eaf5e8] px-3 py-2 text-xs font-semibold text-[#28633a]" role="status">Task created: {createdTask.title}</p> : <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-[10px] text-[#899488]">{canCreateTasks ? 'Review and edit the fields, then approve task creation.' : 'Only workspace owners and admins can create tasks.'}</p><button type="button" onClick={() => { void acceptTaskSuggestion(suggestion) }} disabled={!canCreateTasks || !draft.projectId || !draft.title.trim() || acceptingSuggestionId !== null} className="rounded-full bg-[#005b32] px-4 py-2 text-[11px] font-semibold text-white hover:bg-[#004928] disabled:cursor-not-allowed disabled:opacity-50">{acceptingSuggestionId === suggestion.id ? 'Creating task…' : 'Approve and create task'}</button></div>}
                  </article>
                })}
              </div>
            </div>
          </section>

          <div className="flex min-h-[320px] max-h-[58vh] flex-1 flex-col overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite" aria-relevant="additions text">
            {isLoadingMessages ? (
              <div className="m-auto flex items-center gap-2 text-xs text-[#7a897b]" role="status"><span className="h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" /> Loading messages…</div>
            ) : messages.length === 0 ? (
              <div className="m-auto w-full max-w-xl py-5 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eff3eb] text-xl text-[#54765a]" aria-hidden="true">✦</div>
                <h3 className="mt-4 text-lg font-semibold tracking-[-0.02em] text-[#2d3e32]">How can I help?</h3>
                <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#839083]">I can help with plans, ideas, technical questions, and workspace context available to this assistant. I cannot access workspace documents or files.</p>
                <div className="mt-6 grid gap-2 text-left sm:grid-cols-2">
                  {suggestedPrompts.map((prompt) => <button key={prompt} type="button" disabled={isSending || isLoadingMessages || isLoadingConversations} onClick={() => startFromPrompt(prompt)} className="rounded-xl border border-[#e3e9df] bg-white px-3.5 py-3 text-left text-xs leading-5 text-[#5d6e60] transition hover:border-[#b8cbb8] hover:bg-[#f8faf6] disabled:opacity-60">{prompt}</button>)}
                </div>
              </div>
            ) : (
              <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
                {hasOlderMessages && <div className="flex justify-center"><button type="button" onClick={() => { void loadOlderMessages() }} disabled={isLoadingOlderMessages} className="rounded-full border border-[#dfe6dc] bg-white px-3.5 py-2 text-[11px] font-semibold text-[#5d6e60] hover:bg-[#f8faf6] disabled:opacity-60">{isLoadingOlderMessages ? 'Loading older messages…' : 'Load older messages'}</button></div>}
                {messages.map((message) => (
                  <article key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[92%] rounded-2xl px-4 py-3 sm:max-w-[82%] ${message.role === 'user' ? 'rounded-br-md bg-[#005b32] text-white' : 'rounded-bl-md border border-[#e6ebe3] bg-[#f7f8f3] text-[#35463a]'}`}>
                      <p className={`mb-1.5 text-[10px] font-semibold tracking-wide ${message.role === 'user' ? 'text-white/70' : 'text-[#718474]'}`}>{message.role === 'user' ? 'You' : 'SyncSpace AI'}</p>
                      <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.content}</p>
                    </div>
                  </article>
                ))}
                {isSending && <div className="flex justify-start" role="status" aria-label="Assistant is responding"><div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#e6ebe3] bg-[#f7f8f3] px-4 py-3 text-xs text-[#7a897b]"><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" /> Thinking…</div></div>}
                <div ref={endOfMessages} />
              </div>
            )}
          </div>

          <div className="border-t border-[#e8ece5] bg-[#fcfcf8] px-4 py-4 sm:px-6">
            {error && <div className="mx-auto mb-3 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-3.5 py-3 text-xs text-[#943d34]" role="alert">
              <span>{error}</span>
              {failedRequest?.retryable && failedRequest.conversationId === activeConversationId ? (
                <button type="button" disabled={isSending} onClick={() => { void sendMessage(failedRequest.message, failedRequest) }} className="rounded-full border border-[#e8c4bf] px-3 py-1.5 font-semibold hover:bg-white disabled:opacity-50">Retry message</button>
              ) : retryLoad === 'conversations' ? (
                <button type="button" onClick={() => { setError(''); setRetryLoad(null); setIsLoadingConversations(true); setConversationLoadAttempt((value) => value + 1) }} className="rounded-full border border-[#e8c4bf] px-3 py-1.5 font-semibold hover:bg-white">Retry loading</button>
              ) : retryLoad === 'messages' ? (
                <button type="button" onClick={() => { setError(''); setRetryLoad(null); setIsLoadingMessages(true); setMessageLoadAttempt((value) => value + 1) }} className="rounded-full border border-[#e8c4bf] px-3 py-1.5 font-semibold hover:bg-white">Retry loading</button>
              ) : null}
            </div>}
            <form onSubmit={handleSubmit} className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-[#dfe6dc] bg-white p-2 shadow-sm focus-within:border-[#9eb69f]">
              <label className="sr-only" htmlFor="workspace-ai-message">Ask SyncSpace AI</label>
              <textarea id="workspace-ai-message" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleKeyDown} maxLength={2_000} rows={1} placeholder="Ask a question…" disabled={isSending || isLoadingMessages || isLoadingConversations} className="max-h-32 min-h-10 flex-1 resize-y bg-transparent px-2.5 py-2 text-sm leading-5 text-[#304135] outline-none placeholder:text-[#a0a99e] disabled:opacity-60" />
              <button type="submit" disabled={!draft.trim() || isSending || isLoadingMessages || isLoadingConversations} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[#005b32] px-4 text-xs font-semibold text-white transition hover:bg-[#004928] disabled:cursor-not-allowed disabled:bg-[#bdc9bd]">{isSending ? 'Sending…' : 'Send'}</button>
            </form>
            <p className="mx-auto mt-2 max-w-3xl text-[10px] text-[#9aa398]">Your conversations are private to you. Workspace context is limited to basic details, members, projects, and tasks. Enter to send · Shift + Enter for a new line</p>
          </div>
        </div>
      </div>
    </section>
  )
}

function SummarySection({ title, content, empty = 'Nothing was explicitly noted.' }: { title: string; content: string | string[]; empty?: string }) {
  const items = Array.isArray(content) ? content : null
  return <div className="rounded-xl border border-[#e7ece3] bg-white/80 p-3">
    <h5 className="text-[10px] font-semibold uppercase tracking-wide text-[#607463]">{title}</h5>
    {items ? items.length ? <ul className="mt-1.5 list-disc space-y-1 pl-4 leading-5 text-[#435548]">{items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul> : <p className="mt-1.5 leading-5 text-[#899488]">{empty}</p> : <p className="mt-1.5 whitespace-pre-wrap leading-5 text-[#435548]">{content}</p>}
  </div>
}
