import { SyncSpaceLogo } from './SyncSpaceLogo'
import { BackendStatus } from './BackendStatus'
import type { AuthModalIntent } from './Navbar'

interface LandingSectionsProps {
  onOpenModal: (intent: AuthModalIntent) => void
}

const FEATURES = [
  {
    title: 'Shared workspaces',
    description:
      'Organize projects, living notes, and team knowledge in calm, structured spaces everyone can navigate effortlessly.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="4" width="8" height="7" rx="1.5" />
        <rect x="13" y="4" width="8" height="7" rx="1.5" />
        <rect x="3" y="13" width="18" height="7" rx="1.5" />
      </svg>
    ),
  },
  {
    title: 'Real-time collaboration',
    description:
      'Co-edit documents, align on decisions, and discuss work right alongside your shared files without losing context.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="9" cy="8" r="3" />
        <path d="M4 19a5 5 0 0 1 10 0" />
        <circle cx="17" cy="9" r="2.5" />
        <path d="M16 19a4 4 0 0 1 4-4" />
      </svg>
    ),
  },
  {
    title: 'AI-assisted clarity',
    description:
      'Surface answers across conversations, summarize long threads, and turn scattered notes into clear next steps.',
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" />
      </svg>
    ),
  },
] as const

const STEPS = [
  {
    step: '01',
    title: 'Create your space',
    description:
      'Start a focused workspace for your team, study group, or product initiative in seconds.',
  },
  {
    step: '02',
    title: 'Collaborate in real time',
    description:
      'Bring documents, conversations, and active tasks together so everyone sees the latest context.',
  },
  {
    step: '03',
    title: 'Build with shared momentum',
    description:
      'Use AI assistance to synthesize knowledge, track progress, and ship work together.',
  },
] as const

/**
 * Minimal below-the-fold sections supporting navbar anchors and footer branding.
 */
export function LandingSections({ onOpenModal }: LandingSectionsProps) {
  return (
    <>
      <section
        id="features"
        aria-labelledby="features-heading"
        className="border-t border-[#dde3d8]/80 bg-[#f8f7ef] px-5 py-20 sm:px-8 sm:py-24"
      >
        <div className="mx-auto max-w-[1160px]">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold tracking-[0.14em] text-[#005b32] uppercase">
              Features
            </p>
            <h2
              id="features-heading"
              className="font-display mt-3 text-3xl font-bold tracking-tight text-[#17251d] sm:text-4xl"
            >
              Everything your team needs, in sync
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#637267]">
              Designed for calm focus and effortless teamwork without noisy
              clutter.
            </p>
          </div>

          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {FEATURES.map((feature) => (
              <article
                key={feature.title}
                className="rounded-2xl border border-[#dde3d8] bg-[#fcfbf7] p-7 transition-colors hover:border-[#c6d0c0]"
              >
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#005b32]/10 text-[#005b32]">
                  {feature.icon}
                </div>
                <h3 className="font-display mt-5 text-lg font-semibold text-[#17251d]">
                  {feature.title}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#637267]">
                  {feature.description}
                </p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section
        id="how-it-works"
        aria-labelledby="how-it-works-heading"
        className="border-t border-[#dde3d8]/80 bg-[#faf9f4] px-5 py-20 sm:px-8 sm:py-24"
      >
        <div className="mx-auto max-w-[1160px]">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold tracking-[0.14em] text-[#005b32] uppercase">
              How It Works
            </p>
            <h2
              id="how-it-works-heading"
              className="font-display mt-3 text-3xl font-bold tracking-tight text-[#17251d] sm:text-4xl"
            >
              From scattered ideas to shared progress
            </h2>
          </div>

          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-[#dde3d8] bg-[#f8f7ef] p-7"
              >
                <span className="font-display text-xs font-bold tracking-widest text-[#005b32]">
                  {item.step}
                </span>
                <h3 className="font-display mt-3 text-lg font-semibold text-[#17251d]">
                  {item.title}
                </h3>
                <p className="mt-2.5 text-sm leading-relaxed text-[#637267]">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        id="about"
        aria-labelledby="about-heading"
        className="border-t border-[#dde3d8]/80 bg-[#f8f7ef] px-5 py-20 sm:px-8 sm:py-24"
      >
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-xs font-semibold tracking-[0.14em] text-[#005b32] uppercase">
            About SyncSpace
          </p>
          <h2
            id="about-heading"
            className="font-display mt-3 text-3xl font-bold tracking-tight text-[#17251d] sm:text-4xl"
          >
            Collaborate. Learn. Build Together.
          </h2>
          <p className="mt-5 text-base leading-relaxed text-[#637267] sm:text-lg">
            SyncSpace brings together real-time collaboration and thoughtful AI
            assistance in one quiet, dependable workspace so teams and learners
            can stay aligned on what matters most.
          </p>
          <div className="mt-8">
            <button
              type="button"
              onClick={() => onOpenModal('get-started')}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#005b32] px-6.5 py-3 text-sm font-medium text-white shadow-sm transition-all hover:bg-[#004928] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]"
            >
              <span>Get started free</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#dde3d8]/80 bg-[#faf9f4] px-5 py-10 sm:px-8">
        <div className="mx-auto flex max-w-[1160px] flex-col items-center justify-between gap-4 sm:flex-row">
          <div className="flex flex-col items-center gap-1.5 sm:flex-row sm:gap-4">
            <SyncSpaceLogo />
            <span className="text-sm text-[#637267]">
              Collaborate. Learn. Build Together.
            </span>
          </div>
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-6">
            <BackendStatus />
            <p className="text-xs text-[#637267]">
              © {new Date().getFullYear()} SyncSpace. All rights reserved.
            </p>
          </div>
        </div>
      </footer>
    </>
  )
}
