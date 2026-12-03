import { HeroBackground } from './HeroBackground'
import type { AuthModalIntent } from './Navbar'

interface HeroSectionProps {
  onOpenModal: (intent: AuthModalIntent) => void
}

/**
 * Primary above-the-fold hero section for SyncSpace.
 */
export function HeroSection({ onOpenModal }: HeroSectionProps) {
  return (
    <section
      id="home"
      aria-labelledby="hero-heading"
      className="relative flex min-h-[calc(100vh-4rem)] items-center justify-center overflow-hidden bg-[#f8f7ef] px-5 py-16 sm:px-8 sm:py-20"
    >
      <HeroBackground />

      <div className="relative z-10 mx-auto max-w-4xl text-center">
        <h1
          id="hero-heading"
          className="font-display text-[2.5rem] leading-[1.08] font-bold tracking-[-0.03em] text-[#17251d] sm:text-[3.5rem] md:text-[4rem] lg:text-[4.35rem]"
        >
          <span className="block">Your workspace.</span>
          <span className="block text-[#005b32]">Your collaboration.</span>
          <span className="block">Your productivity.</span>
        </h1>

        <p className="mx-auto mt-6 max-w-[680px] text-[15.5px] leading-[1.65] font-normal text-[#637267] sm:text-[16.5px]">
          Bring your team, projects, conversations, and knowledge together in one
          collaborative workspace. Work smarter, stay connected, and build
          together.
        </p>

        <div className="mt-8 flex flex-col items-center justify-center gap-3.5 sm:mt-9 sm:flex-row">
          <button
            type="button"
            onClick={() => onOpenModal('get-started')}
            className="group inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#005b32] px-6 py-3 text-[14.5px] font-medium text-white shadow-sm transition-all hover:bg-[#004928] hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32] active:scale-[0.98] sm:w-auto"
          >
            <span>Get started free</span>
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </button>

          <a
            href="#features"
            className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-[#dde3d8] bg-white/95 px-6 py-3 text-[14.5px] font-medium text-[#17251d] shadow-[0_1px_2px_rgba(23,37,29,0.03)] transition-all hover:border-[#c3ccbd] hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32] active:scale-[0.98] sm:w-auto"
          >
            <span>Explore features</span>
            <svg
              viewBox="0 0 24 24"
              className="h-4 w-4 text-[#637267]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </a>
        </div>
      </div>
    </section>
  )
}
