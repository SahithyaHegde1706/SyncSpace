import { useEffect, useRef, useState } from 'react'
import { ApiError, getNotifications, getUnreadNotificationCount, markAllNotificationsRead, markNotificationRead, type NotificationSummary } from '../lib/api'
import { useRealtime } from '../contexts/useRealtime'

interface NotificationBellProps { onNavigate: (path: string) => void }

export function NotificationBell({ onNavigate }: NotificationBellProps) {
  const { socket } = useRealtime()
  const [items, setItems] = useState<NotificationSummary[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [isOpen, setIsOpen] = useState(false)
  const [error, setError] = useState('')
  const appliedReadIds = useRef(new Set<string>())
  const knownNotificationIds = useRef(new Set<string>())

  useEffect(() => {
    let controller: AbortController | null = null
    let disposed = false
    const refresh = () => {
      controller?.abort()
      controller = new AbortController()
      const request = controller
      void Promise.all([getNotifications(request.signal), getUnreadNotificationCount(request.signal)])
        .then(([notifications, count]) => {
          if (disposed || request.signal.aborted) return
          setItems(notifications.notifications)
          setUnreadCount(count.count)
          appliedReadIds.current = new Set(notifications.notifications.filter((item) => item.readAt).map((item) => item.id))
          knownNotificationIds.current = new Set(notifications.notifications.map((item) => item.id))
          setError('')
        })
        .catch((caught: unknown) => {
          if (!disposed && !request.signal.aborted && !(caught instanceof ApiError && caught.status === 401)) setError('Notifications are temporarily unavailable.')
        })
    }
    refresh()
    socket?.on('connect', refresh)
    const handleAccessRevoked = ({ workspaceId }: { workspaceId: string }) => {
      setItems((current) => current.filter((item) => !(item.workspace === workspaceId && item.type.startsWith('message:'))))
      refresh()
    }
    socket?.on('workspace:accessRevoked', handleAccessRevoked)
    return () => {
      disposed = true
      controller?.abort()
      socket?.off('connect', refresh)
      socket?.off('workspace:accessRevoked', handleAccessRevoked)
    }
  }, [socket])

  useEffect(() => {
    if (!socket) return
    const handleNew = ({ notification }: { notification: NotificationSummary }) => {
      if (knownNotificationIds.current.has(notification.id)) return
      knownNotificationIds.current.add(notification.id)
      if (!notification.readAt) setUnreadCount((count) => count + 1)
      setItems((current) => [notification, ...current].slice(0, 50))
    }
    const handleRead = ({ notificationId, readAt }: { notificationId: string; readAt: string }) => {
      if (!appliedReadIds.current.has(notificationId)) { appliedReadIds.current.add(notificationId); setUnreadCount((count) => Math.max(0, count - 1)) }
      setItems((current) => current.map((item) => item.id === notificationId ? { ...item, readAt } : item))
    }
    const handleReadAll = ({ readAt }: { readAt: string }) => {
      setItems((current) => current.map((item) => { appliedReadIds.current.add(item.id); return { ...item, readAt: item.readAt ?? readAt } }))
      setUnreadCount(0)
    }
    socket.on('notification:new', handleNew)
    socket.on('notification:read', handleRead)
    socket.on('notification:readAll', handleReadAll)
    return () => { socket.off('notification:new', handleNew); socket.off('notification:read', handleRead); socket.off('notification:readAll', handleReadAll) }
  }, [socket])

  const markRead = async (notification: NotificationSummary) => {
    try {
      const result = await markNotificationRead(notification.id)
      const readAt = result.notification?.readAt ?? new Date().toISOString()
      if (!appliedReadIds.current.has(notification.id)) { appliedReadIds.current.add(notification.id); setUnreadCount((count) => Math.max(0, count - 1)) }
      setItems((current) => current.map((item) => item.id === notification.id ? { ...item, readAt } : item))
    } catch { setError('Could not mark the notification as read.') }
  }

  const markAllRead = async () => {
    try {
      await markAllNotificationsRead()
      const readAt = new Date().toISOString()
      setItems((current) => current.map((item) => { appliedReadIds.current.add(item.id); return { ...item, readAt: item.readAt ?? readAt } }))
      setUnreadCount(0)
    } catch { setError('Could not update notifications.') }
  }

  const openNotification = (notification: NotificationSummary) => {
    if (!notification.readAt) void markRead(notification)
    setIsOpen(false)
    const conversationQuery = notification.type.startsWith('message:') ? '?conversation=1' : ''
    if (notification.project) onNavigate(`/projects/${notification.project}${conversationQuery}`)
    else onNavigate(`/workspaces/${notification.workspace}${conversationQuery}`)
  }

  return (
    <div className="relative">
      <button type="button" onClick={() => setIsOpen((open) => !open)} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`} aria-expanded={isOpen} className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[#dfe6dc] bg-white text-[#536557] transition hover:bg-[#f2f5ee]"><svg viewBox="0 0 24 24" fill="none" className="h-5 w-5" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>{unreadCount > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-[#b9523c] px-1 text-[10px] font-bold leading-5 text-white">{unreadCount > 99 ? '99+' : unreadCount}</span>}</button>
      {isOpen && <div className="absolute right-0 z-50 mt-2 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-[#e1e7dc] bg-[#fffefa] shadow-[0_18px_50px_rgba(26,43,31,0.18)]">
        <div className="flex items-center justify-between border-b border-[#edf0e9] px-4 py-3"><div><h2 className="text-sm font-semibold text-[#304135]">Notifications</h2><p className="text-[11px] text-[#879287]">{unreadCount} unread</p></div><button type="button" disabled={!unreadCount} onClick={() => { void markAllRead() }} className="text-xs font-medium text-[#005b32] disabled:text-[#a4ada3]">Mark all read</button></div>
        {error && <p role="alert" className="px-4 pt-3 text-xs text-[#943d34]">{error}</p>}
        <div className="max-h-[min(65vh,440px)] overflow-y-auto">{items.length ? items.map((notification) => <button key={notification.id} type="button" onClick={() => openNotification(notification)} className={`block w-full border-b border-[#f0f1ec] px-4 py-3 text-left transition hover:bg-[#f7f8f2] ${notification.readAt ? '' : 'bg-[#f3f7f0]'}`}><div className="flex items-start gap-2.5"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${notification.readAt ? 'bg-transparent' : 'bg-[#5f8a69]'}`} /><span className="min-w-0"><span className="block text-xs leading-5 text-[#445448]">{notification.message}</span><span className="mt-1 block text-[10px] text-[#98a197]">{notification.actor?.name ? `${notification.actor.name} · ` : ''}{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(notification.createdAt))}</span></span></div></button>) : <p className="px-4 py-8 text-center text-xs text-[#8c988d]">You’re all caught up.</p>}</div>
      </div>}
    </div>
  )
}
