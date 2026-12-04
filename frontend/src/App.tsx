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
  const [location, setLocation] = useState(() => ({ pathname: window.location.pathname, search: window.location.search }))

  useEffect(() => {
    const syncLocation = () => setLocation({ pathname: window.location.pathname, search: window.location.search })
    window.addEventListener('popstate', syncLocation)
    return () => window.removeEventListener('popstate', syncLocation)
  }, [])

  const navigate = useCallback((path: string, replace = false) => {
    const nextLocation = new URL(path, window.location.origin)
    const nextPath = `${nextLocation.pathname}${nextLocation.search}${nextLocation.hash}`
    if (replace) window.history.replaceState(null, '', nextPath)
    else if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== nextPath) window.history.pushState(null, '', nextPath)
    setLocation({ pathname: nextLocation.pathname, search: nextLocation.search })
    window.scrollTo(0, 0)
  }, [])

  const route = location.pathname.replace(/\/+$/, '') || '/'
  const openConversation = new URLSearchParams(location.search).get('conversation') === '1'
  const workspaceMatch = route.match(/^\/workspaces\/([^/]+)$/)
  const projectMatch = route.match(/^\/projects\/([^/]+)$/)

  if (route === '/dashboard' || route === '/profile' || workspaceMatch || projectMatch) {
    if (isLoading) return <RouteLoading />
    if (!isAuthenticated) return <RouteRedirect to="/login" navigate={navigate} />
    if (route === '/profile') return <ProfilePage onNavigate={navigate} />
    const onLogout = () => { logout(); navigate('/login', true) }
    if (workspaceMatch) return <WorkspacePage key={`${workspaceMatch[1]}:${openConversation}`} workspaceId={decodeURIComponent(workspaceMatch[1])} openConversation={openConversation} onLogout={onLogout} onNavigate={navigate} />
    if (projectMatch) return <ProjectPage key={`${projectMatch[1]}:${openConversation}`} projectId={decodeURIComponent(projectMatch[1])} openConversation={openConversation} onLogout={onLogout} onNavigate={navigate} />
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
