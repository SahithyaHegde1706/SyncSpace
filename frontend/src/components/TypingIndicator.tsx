import type { TypingUser } from '../realtime/useTyping'

export function TypingIndicator({ users }: { users: TypingUser[] }) {
  if (!users.length) return null
  const names = users.length === 1 ? users[0]!.name : users.length === 2 ? `${users[0]!.name} and ${users[1]!.name}` : `${users[0]!.name} and ${users.length - 1} others`
  return <p aria-live="polite" className="flex items-center gap-2 text-xs text-[#728173]"><span className="flex gap-0.5" aria-hidden="true"><i className="h-1 w-1 animate-bounce rounded-full bg-[#67866b] [animation-delay:-0.2s]" /><i className="h-1 w-1 animate-bounce rounded-full bg-[#67866b] [animation-delay:-0.1s]" /><i className="h-1 w-1 animate-bounce rounded-full bg-[#67866b]" /></span>{names} {users.length === 1 ? 'is' : 'are'} typing</p>
}
