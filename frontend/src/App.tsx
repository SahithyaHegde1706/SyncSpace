import { useEffect, useState } from 'react'
import { AuthPage } from './components/AuthPage'
import { HeroSection } from './components/HeroSection'
import { LandingSections } from './components/LandingSections'
import { Navbar, type AuthModalIntent } from './components/Navbar'

function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname)

  useEffect(() => {
    const syncPathname = () => setPathname(window.location.pathname)
    window.addEventListener('popstate', syncPathname)
    return () => window.removeEventListener('popstate', syncPathname)
  }, [])

  const navigate = (path: string) => {
    if (window.location.pathname !== path) window.history.pushState(null, '', path)
    setPathname(path)
    window.scrollTo(0, 0)
  }

  const route = pathname.replace(/\/+$/, '') || '/'
  if (route === '/signup' || route === '/login') {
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
