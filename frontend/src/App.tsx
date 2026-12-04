import { useCallback, useEffect, useState } from 'react'
import { AuthPage } from './components/AuthPage'
import { DashboardPage } from './components/DashboardPage'
import { HeroSection } from './components/HeroSection'
import { LandingSections } from './components/LandingSections'
import { Navbar, type AuthModalIntent } from './components/Navbar'
import { ProfilePage } from './components/ProfilePage'
import { ProjectPage } from './components/ProjectPage'
import { WorkspacePage } from './components/WorkspacePage'
import { useAuth } from './contexts/useAuth'

function RouteLoading() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f8f7ef] px-5 text-[#637267]" role="status">
      <span className="inline-flex items-center gap-3 text-sm">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" />
        Checking your SyncSpace session...
      </span>
    </main>
  )
}

function RouteRedirect({ to, navigate }: { to: string; navigate: (path: string, replace?: boolean) => void }) {
  useEffect(() => navigate(to, true), [navigate, to])
  return <RouteLoading />
}

function App() {
  const { isAuthenticated, isLoading, logout } = useAuth()
  const [pathname, setPathname] = useState(() => window.location.pathname)

  useEffect(() => {
    const syncPathname = () => setPathname(window.location.pathname)
    window.addEventListener('popstate', syncPathname)
    return () => window.removeEventListener('popstate', syncPathname)
  }, [])

  const navigate = useCallback((path: string, replace = false) => {
    if (replace) window.history.replaceState(null, '', path)
    else if (window.location.pathname !== path) window.history.pushState(null, '', path)
    setPathname(path)
    window.scrollTo(0, 0)
  }, [])

  const route = pathname.replace(/\/+$/, '') || '/'
  const workspaceMatch = route.match(/^\/workspaces\/([^/]+)$/)
  const projectMatch = route.match(/^\/projects\/([^/]+)$/)

  if (route === '/dashboard' || route === '/profile' || workspaceMatch || projectMatch) {
    if (isLoading) return <RouteLoading />
    if (!isAuthenticated) return <RouteRedirect to="/login" navigate={navigate} />
    if (route === '/profile') return <ProfilePage onNavigate={navigate} />
    const onLogout = () => { logout(); navigate('/login', true) }
    if (workspaceMatch) return <WorkspacePage key={workspaceMatch[1]} workspaceId={decodeURIComponent(workspaceMatch[1])} onLogout={onLogout} onNavigate={navigate} />
    if (projectMatch) return <ProjectPage key={projectMatch[1]} projectId={decodeURIComponent(projectMatch[1])} onLogout={onLogout} onNavigate={navigate} />
    return <DashboardPage onLogout={onLogout} onNavigate={navigate} />
  }

  if (route === '/signup' || route === '/login') {
    if (isLoading) return <RouteLoading />
    if (isAuthenticated) return <RouteRedirect to="/dashboard" navigate={navigate} />
    return <AuthPage key={route} mode={route === '/signup' ? 'signup' : 'login'} onNavigate={navigate} />
  }

  const navigateFromAuthIntent = (intent: AuthModalIntent) => {
    navigate(intent === 'signin' ? '/login' : '/signup')
  }

  return (
    <div className="min-h-screen bg-[#f8f7ef] text-[#17251d]">
      <Navbar onOpenModal={navigateFromAuthIntent} />

      <main>
        <HeroSection onOpenModal={navigateFromAuthIntent} />
        <LandingSections onOpenModal={navigateFromAuthIntent} />
      </main>
    </div>
  )
}

export default App
