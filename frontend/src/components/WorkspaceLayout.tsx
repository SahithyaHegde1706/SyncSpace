import type { ReactNode } from 'react'
import type { WorkspaceSummary } from '../lib/api'
import { useAuth } from '../contexts/useAuth'
import { useRealtime } from '../contexts/useRealtime'
import { NotificationBell } from './NotificationBell'
import { SyncSpaceLogo } from './SyncSpaceLogo'

interface WorkspaceLayoutProps {
  activePath: string
  children: ReactNode
  onLogout: () => void
  onNavigate: (path: string) => void
  workspaces?: WorkspaceSummary[]
}

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('') || 'S'
}

export function WorkspaceLayout({
  activePath,
  children,
  onLogout,
  onNavigate,
  workspaces = [],
}: WorkspaceLayoutProps) {
  const { user } = useAuth()
  const { isConnected, connectionError } = useRealtime()

  const navLink = (label: string, path: string, icon: string) => (
    <button
      key={path}
      type="button"
      onClick={() => onNavigate(path)}
      aria-current={activePath === path ? 'page' : undefined}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${activePath === path ? 'bg-[#eaf0e7] text-[#005b32]' : 'text-[#68776a] hover:bg-[#f2f4ed] hover:text-[#26382d]'}`}
    >
      <span className="w-5 text-center text-base" aria-hidden="true">{icon}</span>
      {label}
    </button>
  )

  const accountCard = (
    <div className="flex items-center gap-3 rounded-2xl border border-[#e7ebe3] bg-white/70 p-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#e6eee3] text-sm font-semibold text-[#005b32]">
        {user?.avatar ? <img src={user.avatar} alt="" className="h-full w-full object-cover" /> : initials(user?.name ?? '')}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-[#26382d]">{user?.name ?? 'SyncSpace member'}</p>
        <p className="truncate text-xs text-[#849084]">{user?.email}</p>
      </div>
      <button
        type="button"
        onClick={onLogout}
        className="rounded-lg px-2 py-1 text-xs font-medium text-[#788579] transition hover:bg-[#f3f4ee] hover:text-[#005b32]"
        aria-label="Sign out"
      >
        Exit
      </button>
    </div>
  )

  return (
    <div className="min-h-screen bg-[#f8f7ef] text-[#17251d] lg:grid lg:grid-cols-[256px_minmax(0,1fr)]">
      <aside className="hidden min-h-screen flex-col border-r border-[#e1e6dc] bg-[#fbfaf5] px-4 py-6 lg:flex">
        <button type="button" onClick={() => onNavigate('/dashboard')} className="mb-10 self-start rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#005b32]">
          <SyncSpaceLogo />
        </button>
        <nav className="space-y-1" aria-label="Main navigation">
          {navLink('Overview', '/dashboard', '⌂')}
          {navLink('Profile', '/profile', '◉')}
        </nav>
        <div className="mt-9 flex-1">
          <div className="mb-2 flex items-center justify-between px-3">
            <p className="text-[10px] font-semibold tracking-[0.14em] text-[#98a297] uppercase">Workspaces</p>
            <button type="button" onClick={() => onNavigate('/dashboard')} className="rounded px-1.5 text-lg leading-none text-[#78907d] hover:bg-[#edf2e9] hover:text-[#005b32]" aria-label="Go to workspaces">+</button>
          </div>
          {workspaces.length > 0 ? (
            <div className="space-y-1">
              {workspaces.slice(0, 6).map((workspace) => {
                const path = `/workspaces/${workspace.id}`
                const active = activePath === path
                return (
                  <button
                    key={workspace.id}
                    type="button"
                    onClick={() => onNavigate(path)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${active ? 'bg-[#eaf0e7] font-medium text-[#005b32]' : 'text-[#68776a] hover:bg-[#f2f4ed] hover:text-[#26382d]'}`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#e8eee4] text-[10px] font-bold text-[#487255]">{initials(workspace.name)}</span>
                    <span className="truncate">{workspace.name}</span>
                  </button>
                )
              })}
            </div>
          ) : (
            <p className="px-3 py-2 text-xs leading-relaxed text-[#9aa49a]">Your workspaces will appear here.</p>
          )}
        </div>
        {accountCard}
      </aside>

      <div className="min-w-0">
        <header className="flex items-center justify-between border-b border-[#e1e6dc] bg-[#fbfaf5]/80 px-4 py-4 sm:px-7 lg:hidden">
          <button type="button" onClick={() => onNavigate('/dashboard')} className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#005b32]">
            <SyncSpaceLogo />
          </button>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => onNavigate('/profile')} className="rounded-full border border-[#dde3d8] bg-white px-3 py-2 text-xs font-medium text-[#506153]">Profile</button>
            <NotificationBell onNavigate={onNavigate} />
            <button type="button" onClick={onLogout} className="rounded-full bg-[#005b32] px-3 py-2 text-xs font-medium text-white">Sign out</button>
          </div>
        </header>
        <header className="hidden items-center justify-end gap-4 border-b border-[#e1e6dc] bg-[#fbfaf5]/75 px-7 py-3 lg:flex">
          <span className="flex items-center gap-2 text-xs text-[#819082]" title={connectionError || (isConnected ? 'Real-time connection is active.' : 'Waiting for real-time connection.')}><span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-[#4f9862]' : 'bg-[#c5a76c]'}`} />{isConnected ? 'Live' : 'Reconnecting'}</span>
          <NotificationBell onNavigate={onNavigate} />
        </header>
        <main className="mx-auto w-full max-w-[1320px] px-4 py-7 sm:px-7 sm:py-9 xl:px-10">
          {children}
        </main>
      </div>
    </div>
  )
}
