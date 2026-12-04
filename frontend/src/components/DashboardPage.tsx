import { useAuth } from '../contexts/useAuth'
import { SyncSpaceLogo } from './SyncSpaceLogo'

interface DashboardPageProps {
  onLogout: () => void
  onNavigate: (path: string) => void
}

export function DashboardPage({ onLogout, onNavigate }: DashboardPageProps) {
  const { user } = useAuth()

  return (
    <main className="min-h-screen bg-[#f8f7ef] px-5 py-8 text-[#17251d] sm:px-8">
      <div className="mx-auto max-w-[1120px]">
        <header className="flex items-center justify-between border-b border-[#dde3d8] pb-5">
          <SyncSpaceLogo />
          <nav className="flex items-center gap-3" aria-label="Account navigation">
            <button
              type="button"
              onClick={() => onNavigate('/profile')}
              className="rounded-full px-4 py-2 text-sm font-medium text-[#26382d] transition hover:text-[#005b32] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]"
            >
              Profile
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="rounded-full border border-[#d5ddd2] bg-white px-4 py-2 text-sm font-medium text-[#26382d] transition hover:border-[#005b32] hover:text-[#005b32] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]"
            >
              Sign out
            </button>
          </nav>
        </header>

        <section className="mt-16 rounded-[1.75rem] border border-[#e2e6dc] bg-[#fffefa] p-7 shadow-[0_18px_55px_rgba(35,55,39,0.06)] sm:mt-24 sm:p-12">
          <p className="text-xs font-semibold tracking-[0.14em] text-[#005b32] uppercase">Your workspace</p>
          <h1 className="font-display mt-3 text-3xl font-semibold tracking-[-0.035em] sm:text-4xl">
            Welcome, {user?.name ?? 'there'}.
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-[#637267] sm:text-base">
            Your SyncSpace account is ready. Your collaborative workspace will appear here as it takes shape.
          </p>
          <p className="mt-3 text-sm text-[#637267]">{user?.email}</p>
          <div className="mt-9 rounded-2xl border border-dashed border-[#cdd8cb] bg-[#f8f7ef]/70 p-6">
            <p className="font-medium text-[#26382d]">Dashboard coming together</p>
            <p className="mt-1.5 text-sm text-[#637267]">This is a starting point for your projects, notes, and team activity.</p>
          </div>
        </section>
      </div>
    </main>
  )
}
