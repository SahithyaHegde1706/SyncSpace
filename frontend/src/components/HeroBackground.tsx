interface SparkleProps {
  className: string
  size?: number
}

function Sparkle({ className, size = 14 }: SparkleProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z" />
    </svg>
  )
}

/**
 * Subtle decorative backdrop for the hero section:
 * warm cream base, faint radial sage glow, fine dot texture,
 * curved side outlines, four-point sparkles, and soft glowing dots.
 */
export function HeroBackground() {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Subtle pale sage radial glows */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(65% 55% at 50% 42%, rgba(0, 91, 50, 0.045) 0%, rgba(248, 247, 239, 0) 75%), radial-gradient(35% 45% at 8% 52%, rgba(0, 91, 50, 0.035) 0%, transparent 70%), radial-gradient(35% 45% at 92% 64%, rgba(0, 91, 50, 0.035) 0%, transparent 70%)',
        }}
      />

      {/* Tiny dotted texture */}
      <div className="syncspace-dot-texture absolute inset-0 opacity-60" />

      {/* Large curved abstract outlines */}
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox="0 0 1440 800"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        {/* Left curved organic sweep */}
        <path
          d="M-30 60 C 180 155, 225 410, 65 745 L -30 780 Z"
          fill="rgba(0, 91, 50, 0.018)"
          stroke="rgba(0, 91, 50, 0.08)"
          strokeWidth="1.25"
        />
        {/* Faint concentric inner-top arc */}
        <circle
          cx="720"
          cy="340"
          r="410"
          stroke="rgba(0, 91, 50, 0.032)"
          strokeWidth="1"
        />
        {/* Right curved organic sweep */}
        <path
          d="M1470 250 C 1255 345, 1225 580, 1410 830 L 1470 830 Z"
          fill="rgba(0, 91, 50, 0.018)"
          stroke="rgba(0, 91, 50, 0.08)"
          strokeWidth="1.25"
        />
      </svg>

      {/* Small 4-point star sparkles */}
      <Sparkle
        size={11}
        className="absolute top-[19%] left-[12.5%] text-[#005b32]/20"
      />
      <Sparkle
        size={16}
        className="absolute top-[21.5%] right-[14.5%] text-[#005b32]/25"
      />
      <Sparkle
        size={13}
        className="absolute bottom-[25%] left-[16%] text-[#005b32]/18"
      />
      <Sparkle
        size={10}
        className="absolute right-[17.5%] bottom-[21.5%] text-[#005b32]/16"
      />

      {/* Subtle glowing dots */}
      <span className="animate-pulse-gentle absolute bottom-[12%] left-[24.5%] h-1.5 w-1.5 rounded-full bg-[#005b32]/30 shadow-[0_0_12px_4px_rgba(0,91,50,0.14)]" />
      <span
        className="animate-pulse-gentle absolute right-[24.5%] bottom-[8.5%] h-1.5 w-1.5 rounded-full bg-[#005b32]/24 shadow-[0_0_10px_3px_rgba(0,91,50,0.1)]"
        style={{ animationDelay: '2.2s' }}
      />
      <span className="absolute top-[25%] left-[31%] h-1 w-1 rounded-full bg-[#005b32]/15" />
      <span className="absolute top-[31%] right-[29%] h-1 w-1 rounded-full bg-[#005b32]/15" />
    </div>
  )
}
