import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import { useAuth } from '../contexts/useAuth'
import { useRealtime } from '../contexts/useRealtime'
import {
  ApiError,
  deletePendingConversationAttachment,
  deleteMessage,
  sendProjectMessage,
  sendWorkspaceMessage,
  uploadConversationAttachment,
  updateMessage,
  type MessageSummary,
  type ConversationReader,
  type UploadedAttachmentSummary,
} from '../lib/api'
import { useConversationMessages } from '../realtime/useConversationMessages'
import { useTyping } from '../realtime/useTyping'
import { TypingIndicator } from './TypingIndicator'

interface ChatPanelProps {
  workspaceId: string
  projectId?: string
  conversationName: string
  contextName: string
  memberCount?: number
  onlineUserIds?: string[]
  memberUserIds?: string[]
  onUnauthorized: () => void
  onUnreadCountChange?: (count: number) => void
}

interface DraftAttachment {
  key: string
  file: File
  previewUrl: string | null
  uploaded?: UploadedAttachmentSummary
  progress: number
  error?: string
}

const maxAttachments = 10
const maxFileSize = 25 * 1024 * 1024

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || '?'
}

function formatTimestamp(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', month: 'short', day: 'numeric' }).format(date)
}

function formatFileSize(size: number) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function apiError(error: unknown) {
  return error instanceof ApiError ? error.message : 'Something went wrong. Please try again.'
}

function avatar(sender: MessageSummary['sender'], isOnline: boolean) {
  return (
    <span className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e6eee3] text-[10px] font-semibold text-[#456b4b]">
      {sender?.avatar ? <img src={sender.avatar} alt="" className="h-full w-full object-cover" /> : initials(sender?.name ?? 'Member')}
      {sender?.id && <span title={isOnline ? 'Online' : 'Offline'} aria-label={isOnline ? 'Online' : 'Offline'} className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full border-2 border-white ${isOnline ? 'bg-[#4f9862]' : 'bg-[#c5ccc3]'}`} />}
    </span>
  )
}

function readerHasRead(reader: ConversationReader, message: MessageSummary) {
  const readerTime = Date.parse(reader.lastReadMessageAt)
  const messageTime = Date.parse(message.createdAt)
  return readerTime > messageTime || (readerTime === messageTime && reader.lastReadMessage >= message.id)
}

export function ChatPanel({ workspaceId, projectId, conversationName, contextName, memberCount, onlineUserIds = [], memberUserIds, onUnauthorized, onUnreadCountChange }: ChatPanelProps) {
  const { user } = useAuth()
  const { isConnected } = useRealtime()
  const { typingUsers, startTyping, stopTyping } = useTyping(workspaceId, projectId, user?.id)
  const { messages, readers, isLoading, isLoadingOlder, hasMore, error, refresh, loadOlder, upsertMessage, markRead } = useConversationMessages({ workspaceId, projectId, joinWorkspaceRoom: false })
  const [draft, setDraft] = useState('')
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [actionError, setActionError] = useState('')
  const [draftAttachments, setDraftAttachments] = useState<DraftAttachment[]>([])
  const fileInputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const stickToBottomRef = useRef(true)
  const initialPositionedRef = useRef(false)
  const skipAutoScrollRef = useRef(false)
  const latestMessageId = [...messages].reverse().find((message) => !message.deletedAt)?.id ?? null
  const latestMessageRef = useRef<string | null>(null)
  const lastReadMessageRef = useRef<string | null>(null)
  const readRequestRef = useRef<string | null>(null)
  const attemptReadRef = useRef<(() => void) | null>(null)
  const messageById = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || messages.length === 0) return
    if (skipAutoScrollRef.current) {
      skipAutoScrollRef.current = false
      return
    }
    if (!initialPositionedRef.current || stickToBottomRef.current) {
      list.scrollTop = list.scrollHeight
      initialPositionedRef.current = true
      stickToBottomRef.current = true
    }
  }, [messages.length])

  const tryMarkVisibleRead = useCallback(() => {
    const messageId = latestMessageId
    const list = listRef.current
    if (!messageId || document.visibilityState !== 'visible' || !list
      || list.scrollHeight - list.scrollTop - list.clientHeight >= 90
      || messageId === lastReadMessageRef.current || readRequestRef.current) return
    readRequestRef.current = messageId
    void markRead(messageId).then((response) => {
      lastReadMessageRef.current = response.readState.lastReadMessage
      onUnreadCountChange?.(response.unreadCount)
      if (latestMessageRef.current && latestMessageRef.current !== lastReadMessageRef.current) {
        window.setTimeout(() => attemptReadRef.current?.(), 0)
      }
    }).catch((caught: unknown) => {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
    }).finally(() => {
      readRequestRef.current = null
    })
  }, [latestMessageId, markRead, onUnauthorized, onUnreadCountChange])
  useEffect(() => {
    latestMessageRef.current = latestMessageId
    attemptReadRef.current = tryMarkVisibleRead
  }, [latestMessageId, tryMarkVisibleRead])

  useEffect(() => {
    const visibilityChanged = () => { if (document.visibilityState === 'visible') tryMarkVisibleRead() }
    document.addEventListener('visibilitychange', visibilityChanged)
    tryMarkVisibleRead()
    return () => document.removeEventListener('visibilitychange', visibilityChanged)
  }, [tryMarkVisibleRead])

  const handleListScroll = () => {
    const list = listRef.current
    if (!list) return
    stickToBottomRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 90
    if (stickToBottomRef.current) tryMarkVisibleRead()
  }

  const handleLoadOlder = async () => {
    const list = listRef.current
    if (!list) return
    const previousHeight = list.scrollHeight
    const previousTop = list.scrollTop
    skipAutoScrollRef.current = true
    await loadOlder()
    window.requestAnimationFrame(() => {
      const current = listRef.current
      if (!current) return
      current.scrollTop = previousTop + current.scrollHeight - previousHeight
      stickToBottomRef.current = false
      skipAutoScrollRef.current = false
    })
  }

  const send = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault()
    const content = draft.trim()
    const uploadedIds = draftAttachments.flatMap((attachment) => attachment.uploaded ? [attachment.uploaded.id] : [])
    const isUploading = draftAttachments.some((attachment) => !attachment.uploaded && !attachment.error)
    if ((!content && uploadedIds.length === 0) || isSending || isUploading || draftAttachments.some((attachment) => attachment.error)) return
    setIsSending(true)
    stopTyping()
    setActionError('')
    try {
      const response = projectId
        ? await sendProjectMessage(projectId, { ...(content ? { content } : {}), ...(uploadedIds.length ? { attachmentIds: uploadedIds } : {}), ...(replyTo ? { replyTo } : {}) })
        : await sendWorkspaceMessage(workspaceId, { ...(content ? { content } : {}), ...(uploadedIds.length ? { attachmentIds: uploadedIds } : {}), ...(replyTo ? { replyTo } : {}) })
      upsertMessage(response.message)
      draftAttachments.forEach((attachment) => { if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl) })
      setDraftAttachments([])
      setDraft('')
      setReplyTo(null)
      stickToBottomRef.current = true
      window.requestAnimationFrame(() => { if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight })
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      else setActionError(apiError(caught))
    } finally {
      setIsSending(false)
    }
  }

  const handleComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send()
    }
  }

  const handleFilesSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    setActionError('')
    const availableSlots = maxAttachments - draftAttachments.length
    if (selectedFiles.length > availableSlots) setActionError(`You can attach up to ${maxAttachments} files to one message.`)
    const accepted: DraftAttachment[] = selectedFiles.slice(0, availableSlots).map((file) => ({
      key: crypto.randomUUID(),
      file,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      progress: 0,
    }))
    for (const item of accepted) {
      if (item.file.size > maxFileSize) {
        item.error = 'Files cannot exceed 25 MB.'
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
        item.previewUrl = null
      }
    }
    setDraftAttachments((current) => [...current, ...accepted])

    for (const item of accepted.filter((attachment) => !attachment.error)) {
      try {
        const response = await uploadConversationAttachment(workspaceId, projectId, item.file, (progress) => {
          setDraftAttachments((current) => current.map((attachment) => attachment.key === item.key ? { ...attachment, progress } : attachment))
        })
        setDraftAttachments((current) => current.map((attachment) => attachment.key === item.key
          ? { ...attachment, uploaded: response.attachment, progress: 100 }
          : attachment))
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
        setDraftAttachments((current) => current.map((attachment) => attachment.key === item.key
          ? { ...attachment, error: apiError(caught) }
          : attachment))
      }
    }
  }

  const removeDraftAttachment = async (attachment: DraftAttachment) => {
    setDraftAttachments((current) => current.filter((item) => item.key !== attachment.key))
    if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
    if (attachment.uploaded) {
      try {
        await deletePendingConversationAttachment(workspaceId, attachment.uploaded.id, projectId)
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
        else setActionError(apiError(caught))
      }
    }
  }

  const saveEdit = async (message: MessageSummary) => {
    const content = editDraft.trim()
    if (!content) {
      setActionError('A message cannot be empty.')
      return
    }
    setActionError('')
    try {
      const response = await updateMessage(message.id, content)
      upsertMessage(response.message)
      setEditingId(null)
      setEditDraft('')
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      else setActionError(apiError(caught))
    }
  }

  const removeMessage = async (message: MessageSummary) => {
    if (!window.confirm('Delete this message? Its content will be replaced with a deleted message notice.')) return
    setActionError('')
    try {
      const response = await deleteMessage(message.id)
      upsertMessage(response.message)
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      else setActionError(apiError(caught))
    }
  }

  return (
    <section className="flex h-[min(76dvh,820px)] min-h-[520px] flex-col overflow-hidden rounded-[1.65rem] border border-[#e1e7dc] bg-[#fffefa] shadow-[0_16px_48px_rgba(35,55,39,0.045)]" aria-label={`${conversationName} conversation`}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#edf0e9] px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold tracking-[0.14em] text-[#819081] uppercase">{contextName}</p>
          <h2 className="mt-0.5 truncate font-display text-lg font-semibold tracking-[-0.025em] text-[#26382d]">{conversationName}</h2>
          {memberCount !== undefined && <p className="mt-0.5 text-xs text-[#8a9689]">{memberUserIds ? `${memberUserIds.filter((id) => onlineUserIds.includes(id)).length} online · ` : ''}{memberCount} {memberCount === 1 ? 'member' : 'members'}</p>}
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-[#e6ebe2] bg-[#fafbf7] px-3 py-1.5 text-[11px] font-medium text-[#6f7e70]" title={isConnected ? 'Realtime connection is active' : 'Realtime connection is reconnecting'}>
          <span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-[#4f9862]' : 'bg-[#c5a76c]'}`} />{isConnected ? 'Live' : 'Reconnecting'}
        </span>
      </header>

      <div ref={listRef} onScroll={handleListScroll} className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#fcfcf8] px-3 py-4 sm:px-6 sm:py-5" aria-live="polite" aria-relevant="additions text">
        {hasMore && (
          <div className="flex justify-center pb-1">
            <button type="button" onClick={() => { void handleLoadOlder() }} disabled={isLoadingOlder} className="rounded-full border border-[#dce5d9] bg-white px-4 py-2 text-xs font-semibold text-[#55705a] transition hover:border-[#b9cfb9] hover:bg-[#f4f8f1] disabled:opacity-60">
              {isLoadingOlder ? 'Loading older messages…' : 'Load older messages'}
            </button>
          </div>
        )}

        {isLoading && messages.length === 0 ? (
          <div className="flex min-h-56 items-center justify-center text-sm text-[#788579]" role="status">
            <span className="mr-3 h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" /> Loading conversation…
          </div>
        ) : error && messages.length === 0 ? (
          <div className="mx-auto my-8 max-w-md rounded-2xl border border-[#efd4d0] bg-white p-5 text-center">
            <p role="alert" className="text-sm leading-6 text-[#8b514a]">{error}</p>
            <button type="button" onClick={() => { void refresh() }} className="mt-4 rounded-full bg-[#005b32] px-4 py-2 text-xs font-semibold text-white">Try again</button>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex min-h-56 flex-col items-center justify-center px-5 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#eaf0e7] text-xl text-[#55765b]" aria-hidden="true">✳</span>
            <h3 className="mt-4 text-sm font-semibold text-[#35463a]">Start the conversation</h3>
            <p className="mt-1 max-w-xs text-xs leading-5 text-[#899589]">Share an update or ask a question with your workspace.</p>
          </div>
        ) : messages.map((message) => {
          const ownMessage = message.sender?.id === user?.id
          const reply = message.replyTo ? messageById.get(message.replyTo) : undefined
          const isEditing = editingId === message.id
          return (
            <article key={message.id} className={`flex items-end gap-2.5 ${ownMessage ? 'flex-row-reverse' : ''}`}>
              {!ownMessage && avatar(message.sender, onlineUserIds.includes(message.sender?.id ?? ''))}
              <div className={`min-w-0 max-w-[88%] sm:max-w-[76%] ${ownMessage ? 'items-end' : 'items-start'} flex flex-col`}>
                <div className={`mb-1 flex items-center gap-2 px-1 text-[11px] text-[#879286] ${ownMessage ? 'flex-row-reverse' : ''}`}>
                  <span className="font-semibold text-[#526254]">{ownMessage ? 'You' : message.sender?.name ?? 'Former member'}</span>
                  <time dateTime={message.createdAt}>{formatTimestamp(message.createdAt)}</time>
                </div>
                <div className={`w-full rounded-2xl border px-3.5 py-3 shadow-[0_3px_12px_rgba(35,55,39,0.025)] sm:px-4 ${ownMessage ? 'rounded-br-md border-[#d4e3d2] bg-[#edf5ea]' : 'rounded-bl-md border-[#e7ebe3] bg-white'}`}>
                  {message.replyTo && <div className="mb-2 border-l-2 border-[#9bb89b] pl-2 text-[11px] text-[#738174]"><span className="font-semibold">Reply to {reply?.sender?.name ?? 'earlier message'}</span><p className="mt-0.5 truncate">{reply?.deletedAt ? 'Message deleted' : reply?.content || 'Original message'}</p></div>}
                  {message.deletedAt ? (
                    <p className="text-sm italic text-[#899589]">This message was deleted.</p>
                  ) : isEditing ? (
                    <div>
                      <textarea value={editDraft} onChange={(event) => setEditDraft(event.target.value)} rows={3} maxLength={5000} className="w-full resize-y rounded-xl border border-[#dbe4d8] bg-white px-3 py-2 text-sm text-[#26382d] outline-none focus:border-[#6e9a74] focus:ring-2 focus:ring-[#6e9a74]/15" aria-label="Edit message" />
                      <div className="mt-2 flex justify-end gap-2 text-xs">
                        <button type="button" onClick={() => { setEditingId(null); setEditDraft('') }} className="rounded-full px-3 py-1.5 font-medium text-[#748174] hover:bg-white">Cancel</button>
                        <button type="button" onClick={() => { void saveEdit(message) }} className="rounded-full bg-[#005b32] px-3 py-1.5 font-semibold text-white">Save</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {message.content && <p className="whitespace-pre-wrap break-words text-sm leading-6 text-[#344438]">{message.content}</p>}
                      {message.attachments.length > 0 && <div className={`${message.content ? 'mt-3' : ''} space-y-2`}>
                        {message.attachments.map((attachment) => (
                          <div key={`${message.id}-${attachment.fileName}-${attachment.sizeBytes}`} className="overflow-hidden rounded-xl border border-[#e6ebe3] bg-[#fafbf8]">
                            {attachment.url && attachment.mimeType.startsWith('image/') ? (
                              <a href={attachment.url} target="_blank" rel="noreferrer" className="block" aria-label={`Open image ${attachment.fileName}`}>
                                <img src={attachment.url} alt={attachment.fileName} loading="lazy" className="max-h-72 w-full object-contain bg-[#f1f4ee]" />
                              </a>
                            ) : null}
                            {attachment.url ? <a href={attachment.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-3 py-2.5 text-xs hover:bg-[#f0f4ed]">
                              <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eaf0e7] text-[10px] font-bold uppercase text-[#537257]">{attachment.fileName.split('.').pop()?.slice(0, 4) ?? 'file'}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-semibold text-[#435447]">{attachment.fileName}</span>
                                <span className="mt-0.5 block text-[10px] text-[#8a9689]">{formatFileSize(attachment.sizeBytes)} · Open or download</span>
                              </span>
                              <span aria-hidden="true" className="text-[#78907a]">↗</span>
                            </a> : <div className="flex items-center gap-3 px-3 py-2.5 text-xs text-[#819082]">
                              <span className="block truncate font-semibold">{attachment.fileName}</span>
                              <span className="shrink-0">Preview temporarily unavailable</span>
                            </div>}
                          </div>
                        ))}
                      </div>}
                    </>
                  )}
                </div>
                <div className={`mt-1 flex items-center gap-2 px-1 text-[10px] text-[#98a196] ${ownMessage ? 'flex-row-reverse' : ''}`}>
                  {message.editedAt && !message.deletedAt && <span>Edited</span>}
                  {ownMessage && !message.deletedAt && (() => {
                    const seenBy = readers.filter((reader) => reader.id !== user?.id && readerHasRead(reader, message))
                    if (seenBy.length === 0) return null
                    const names = seenBy.slice(0, 2).map((reader) => reader.name).join(', ')
                    return <span title={`Read by ${seenBy.map((reader) => reader.name).join(', ')}`}>Seen by {names}{seenBy.length > 2 ? ` +${seenBy.length - 2}` : ''}</span>
                  })()}
                  {!message.deletedAt && !isEditing && <>
                    <button type="button" onClick={() => { setReplyTo(message.id); setActionError('') }} className="rounded px-1 py-0.5 hover:bg-[#edf2e9] hover:text-[#005b32]">Reply</button>
                    {ownMessage && <>
                      <button type="button" onClick={() => { setEditingId(message.id); setEditDraft(message.content ?? '') }} className="rounded px-1 py-0.5 hover:bg-[#edf2e9] hover:text-[#005b32]">Edit</button>
                      <button type="button" onClick={() => { void removeMessage(message) }} className="rounded px-1 py-0.5 hover:bg-[#fff0ed] hover:text-[#9a463a]">Delete</button>
                    </>}
                  </>}
                </div>
              </div>
              {ownMessage && avatar(message.sender, onlineUserIds.includes(message.sender?.id ?? ''))}
            </article>
          )
        })}
      </div>

      {error && messages.length > 0 && <p role="status" className="border-t border-[#f0e7dc] bg-[#fffaf1] px-4 py-2 text-xs text-[#856c42]">{error}</p>}
      {actionError && <p role="alert" className="border-t border-[#f0d9d5] bg-[#fff7f5] px-4 py-2 text-xs text-[#925349]">{actionError}</p>}

      {replyTo && (
        <div className="flex items-center justify-between gap-3 border-t border-[#edf0e9] bg-[#f8faf5] px-4 py-2.5 sm:px-6">
          <p className="min-w-0 truncate text-xs text-[#68776a]">Replying to <span className="font-semibold">{messageById.get(replyTo)?.sender?.name ?? 'message'}</span>: {messageById.get(replyTo)?.content ?? 'Attachment'}</p>
          <button type="button" onClick={() => setReplyTo(null)} className="shrink-0 rounded px-2 py-1 text-xs font-medium text-[#778477] hover:bg-white">Cancel reply</button>
        </div>
      )}
      {draftAttachments.length > 0 && (
        <div className="flex flex-wrap gap-2 border-t border-[#edf0e9] bg-[#fbfcf8] px-3 py-3 sm:px-5">
          {draftAttachments.map((attachment) => (
            <div key={attachment.key} className="relative flex w-full max-w-xs items-center gap-2.5 rounded-xl border border-[#e0e7dc] bg-white p-2 pr-10">
              {attachment.previewUrl
                ? <img src={attachment.previewUrl} alt={`Preview of ${attachment.file.name}`} className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                : <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[#eef3eb] text-[10px] font-bold uppercase text-[#56755a]">{attachment.file.name.split('.').pop()?.slice(0, 4) ?? 'file'}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-[#405144]">{attachment.file.name}</span>
                <span className="mt-0.5 block text-[10px] text-[#899589]">{formatFileSize(attachment.file.size)}{attachment.error ? ` · ${attachment.error}` : attachment.uploaded ? ' · Ready' : ` · Uploading ${attachment.progress}%`}</span>
                {!attachment.uploaded && !attachment.error && <span className="mt-1 block h-1 overflow-hidden rounded-full bg-[#e8eee5]"><span className="block h-full bg-[#5d8c61] transition-[width]" style={{ width: `${attachment.progress}%` }} /></span>}
              </span>
              <button type="button" onClick={() => { void removeDraftAttachment(attachment) }} disabled={!attachment.uploaded && !attachment.error} className="absolute top-2 right-2 rounded-full px-1.5 py-0.5 text-xs text-[#819082] hover:bg-[#f3f5f1] disabled:opacity-40" aria-label={`Remove ${attachment.file.name}`}>×</button>
            </div>
          ))}
        </div>
      )}
      <div className="min-h-5 px-5 pt-1"><TypingIndicator users={typingUsers} /></div>
      <form onSubmit={(event) => { void send(event) }} className="border-t border-[#e9ede5] bg-[#fffefa] p-3 sm:p-4">
        <input ref={fileInputRef} type="file" multiple accept=".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.docx,.xlsx,.pptx" onChange={(event) => { void handleFilesSelected(event) }} className="sr-only" aria-label="Attach files" />
        <div className="flex items-end gap-2 rounded-2xl border border-[#dfe6dc] bg-white p-2 shadow-[0_4px_14px_rgba(35,55,39,0.025)] focus-within:border-[#a8c1a7] focus-within:ring-2 focus-within:ring-[#a8c1a7]/15">
          <button type="button" onClick={() => fileInputRef.current?.click()} disabled={draftAttachments.length >= maxAttachments || isSending} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg text-[#56755a] hover:bg-[#edf4ea] disabled:opacity-40" aria-label="Attach files" title="Attach up to 10 files (25 MB each)">＋</button>
          <textarea value={draft} onChange={(event) => { setDraft(event.target.value); if (event.target.value.trim()) startTyping(); else stopTyping() }} onKeyDown={handleComposerKeyDown} rows={1} maxLength={5000} placeholder="Write a message…" aria-label="Write a message" className="max-h-36 min-h-10 flex-1 resize-y bg-transparent px-2 py-2 text-sm leading-5 text-[#26382d] outline-none placeholder:text-[#a0aa9f]" />
          <button type="submit" disabled={(!draft.trim() && draftAttachments.length === 0) || isSending || draftAttachments.some((attachment) => !attachment.uploaded || attachment.error)} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl bg-[#005b32] px-4 text-xs font-semibold text-white transition hover:bg-[#004928] disabled:cursor-not-allowed disabled:bg-[#bdc9bd]">
            {isSending ? 'Sending…' : 'Send'} <span aria-hidden="true">↗</span>
          </button>
        </div>
        <p className="mt-1.5 px-2 text-[10px] text-[#a0a99e]">Enter to send · Shift + Enter for a new line</p>
      </form>
    </section>
  )
}
