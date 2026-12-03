import { useEffect } from 'react'
import type { AuthModalIntent } from './Navbar'
import { SyncSpaceLogo } from './SyncSpaceLogo'

interface EarlyAccessModalProps {
  intent: AuthModalIntent | null
  onClose: () => void
}

/**
 * Lightweight preview modal for landing CTAs before authentication is wired.
 */
export function EarlyAccessModal({ intent, onClose }: EarlyAccessModalProps) {
  useEffect(() => {
    if (!intent) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [intent, onClose])

  if (!intent) return null

  const isSignIn = intent === 'signin'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#17251d]/30 px-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl border border-[#dde3d8] bg-[#f8f7ef] p-7 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <SyncSpaceLogo />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-[#dde3d8] bg-white text-[#637267] transition-colors hover:text-[#17251d]"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4"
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
          </button>
        </div>

        <h2
          id="preview-modal-title"
          className="font-display mt-6 text-2xl font-bold tracking-tight text-[#17251d]"
        >
          {isSignIn ? 'Sign in is coming soon' : 'Your workspace is almost ready'}
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[#637267]">
          {isSignIn
            ? 'Workspace authentication will be enabled in the next milestone. In the meantime, explore what SyncSpace is built to bring together.'
            : 'Workspace onboarding and real-time collaboration rooms are currently being prepared. Collaborate. Learn. Build Together.'}
        </p>

        <div className="mt-6 flex items-center justify-end gap-3">
          <a
            href="#features"
            onClick={onClose}
            className="rounded-full border border-[#dde3d8] bg-white px-4.5 py-2 text-sm font-medium text-[#17251d] transition-colors hover:border-[#c3ccbd]"
          >
            Explore features
          </a>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full bg-[#005b32] px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-[#004928]"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  )
}
