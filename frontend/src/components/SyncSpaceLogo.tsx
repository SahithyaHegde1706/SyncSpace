interface SyncSpaceLogoProps {
  className?: string
}

/**
 * Brand mark and wordmark for SyncSpace.
 * Renders a minimal collaboration-inspired line icon inside a forest-green circle.
 */
export function SyncSpaceLogo({ className = '' }: SyncSpaceLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#005b32] text-white shadow-xs"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-[18px] w-[18px]"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="9.25" cy="12" r="4.5" />
          <circle cx="14.75" cy="12" r="4.5" />
        </svg>
      </span>
      <span className="font-display text-[17px] font-bold tracking-tight text-[#17251d]">
        SyncSpace
      </span>
    </span>
  )
}
