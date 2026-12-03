import { useState } from 'react'
import { SyncSpaceLogo } from './SyncSpaceLogo'

export type AuthModalIntent = 'signin' | 'get-started'

interface NavbarProps {
  onOpenModal: (intent: AuthModalIntent) => void
}

const NAV_LINKS = [
  { label: 'Home', href: '#home' },
  { label: 'Features', href: '#features' },
  { label: 'How It Works', href: '#how-it-works' },
  { label: 'About', href: '#about' },
] as const

/**
 * Top navigation bar matching the SyncSpace landing layout.
 */
export function Navbar({ onOpenModal }: NavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const handleMobileAction = (intent: AuthModalIntent) => {
    setMobileMenuOpen(false)
    onOpenModal(intent)
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#dde3d8]/80 bg-[#faf9f4]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1160px] items-center justify-between px-5 sm:px-8 md:grid md:grid-cols-[1fr_auto_1fr]">
        <a
          href="#home"
          className="inline-flex justify-self-start rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#005b32]"
          aria-label="SyncSpace home"
        >
          <SyncSpaceLogo />
        </a>

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-8 justify-self-center md:flex"
        >
          {NAV_LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-[#637267] transition-colors hover:text-[#17251d] focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#005b32]"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-6 justify-self-end md:flex">
          <button
            type="button"
            onClick={() => onOpenModal('signin')}
            className="cursor-pointer text-sm font-medium text-[#17251d] transition-colors hover:text-[#005b32] focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#005b32]"
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => onOpenModal('get-started')}
            className="cursor-pointer rounded-full bg-[#005b32] px-5 py-2 text-sm font-medium text-white shadow-xs transition-all hover:bg-[#004928] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32] active:scale-[0.98]"
          >
            Get started
          </button>
        </div>

        <button
          type="button"
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#dde3d8] bg-white/80 text-[#17251d] transition-colors hover:bg-white md:hidden"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-nav-menu"
          aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setMobileMenuOpen((prev) => !prev)}
        >
          {mobileMenuOpen ? (
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="4" x2="20" y1="7" y2="7" />
              <line x1="4" x2="20" y1="12" y2="12" />
              <line x1="4" x2="20" y1="17" y2="17" />
            </svg>
          )}
        </button>
      </div>

      {mobileMenuOpen && (
        <div
          id="mobile-nav-menu"
          className="border-t border-[#dde3d8]/80 bg-[#faf9f4] px-5 py-4 md:hidden"
        >
          <nav aria-label="Mobile navigation" className="flex flex-col gap-3">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg px-2 py-1.5 text-sm font-medium text-[#637267] transition-colors hover:bg-[#f0efe4] hover:text-[#17251d]"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="mt-4 flex items-center gap-3 border-t border-[#dde3d8]/70 pt-4">
            <button
              type="button"
              onClick={() => handleMobileAction('signin')}
              className="flex-1 cursor-pointer rounded-full border border-[#dde3d8] bg-white px-4 py-2.5 text-sm font-medium text-[#17251d] transition-colors hover:border-[#c3ccbd]"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => handleMobileAction('get-started')}
              className="flex-1 cursor-pointer rounded-full bg-[#005b32] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#004928]"
            >
              Get started
            </button>
          </div>
        </div>
      )}
    </header>
  )
}
