import { useEffect, useState } from 'react'
import { getHealth } from '../lib/api'

type ConnectionState = 'checking' | 'connected' | 'unavailable'

const STATUS_LABELS: Record<ConnectionState, string> = {
  checking: 'Checking connection...',
  connected: 'Backend connected',
  unavailable: 'Backend unavailable',
}

export function BackendStatus() {
  const [state, setState] = useState<ConnectionState>('checking')

  useEffect(() => {
    const controller = new AbortController()

    getHealth(controller.signal)
      .then(({ status }) => setState(status === 'ok' ? 'connected' : 'unavailable'))
      .catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          setState('unavailable')
        }
      })

    return () => controller.abort()
  }, [])

  const dotColor =
    state === 'connected' ? 'bg-[#18814b]' : state === 'unavailable' ? 'bg-[#a45b43]' : 'bg-[#9a9b88]'

  return (
    <span className="inline-flex items-center gap-2 text-xs text-[#637267]" role="status" aria-live="polite">
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
      {STATUS_LABELS[state]}
    </span>
  )
}
