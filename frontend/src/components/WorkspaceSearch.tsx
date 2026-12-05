import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, searchWorkspaceContent, type WorkspaceSearchResult, type WorkspaceSearchType } from '../lib/api'

interface WorkspaceSearchProps {
  workspaceId: string
  onUnauthorized: () => void
  onOpenSource: (section: WorkspaceSearchResult['navigation']['section'], id?: string) => void
}

const filters: Array<{ value: WorkspaceSearchType; label: string }> = [
  { value: 'conversations', label: 'Conversations' },
  { value: 'projects', label: 'Projects' }, { value: 'tasks', label: 'Tasks' },
  { value: 'meeting-notes', label: 'Meeting notes' }, { value: 'project-reports', label: 'AI progress reports' },
]
const suggestions = ['What did we decide about the dashboard redesign?', 'Which tasks are overdue?', 'Find meeting notes about the project deadline.']

export function WorkspaceSearch({ workspaceId, onUnauthorized, onOpenSource }: WorkspaceSearchProps) {
  const [query, setQuery] = useState('')
  const [selectedTypes, setSelectedTypes] = useState<WorkspaceSearchType[]>(filters.map((filter) => filter.value))
  const [results, setResults] = useState<WorkspaceSearchResult[]>([])
  const [answer, setAnswer] = useState('')
  const [answerNotice, setAnswerNotice] = useState('')
  const [synthesize, setSynthesize] = useState(true)
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [errorRetryable, setErrorRetryable] = useState(false)
  const requestId = useRef(0)
  const activeController = useRef<AbortController | null>(null)

  useEffect(() => () => activeController.current?.abort(), [])

  const runSearch = async (value = query) => {
    const clean = value.trim()
    if (!clean || isLoading) return
    activeController.current?.abort()
    const controller = new AbortController()
    activeController.current = controller
    const request = ++requestId.current
    setIsLoading(true); setError(''); setErrorRetryable(false); setResults([]); setAnswer('')
    try {
      const response = await searchWorkspaceContent(workspaceId, { query: clean, types: selectedTypes, limit: 20, synthesizeAnswer: synthesize }, controller.signal)
      if (request !== requestId.current) return
      setResults(response.results); setAnswer(response.answer ?? ''); setAnswerNotice(response.answerError?.message ?? '')
    } catch (caught) {
      if (controller.signal.aborted || request !== requestId.current) return
      if (caught instanceof ApiError && caught.status === 401) onUnauthorized()
      else setError(caught instanceof ApiError ? caught.message : 'Search could not be completed. Please try again.')
      setErrorRetryable(!(caught instanceof ApiError) || caught.retryable)
    } finally {
      if (request === requestId.current) setIsLoading(false)
    }
  }
  const submit = (event: FormEvent) => { event.preventDefault(); void runSearch() }
  const toggle = (value: WorkspaceSearchType) => setSelectedTypes((current) => current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
  const retry = () => { void runSearch(query) }
  const invalidateCurrentSearch = () => {
    requestId.current += 1
    activeController.current?.abort()
    activeController.current = null
    setIsLoading(false); setResults([]); setAnswer(''); setAnswerNotice(''); setError(''); setErrorRetryable(false)
  }
  const updateQuery = (value: string) => { invalidateCurrentSearch(); setQuery(value) }

  return <main className="mx-auto w-full max-w-5xl space-y-5" aria-labelledby="workspace-search-title">
    <header className="rounded-2xl border border-[#e1e7dc] bg-[#fffefa] p-5 sm:p-7">
      <div className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eaf0e7] text-lg text-[#005b32]" aria-hidden="true">⌕</span><div><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#65836a]">Workspace search</p><h1 id="workspace-search-title" className="mt-1 font-display text-xl font-semibold text-[#26382d]">Find answers across this workspace</h1><p className="mt-1 text-sm leading-6 text-[#7b887b]">Search conversations, projects, tasks, meeting notes, and AI progress reports by keyword.</p></div></div>
      <form onSubmit={submit} className="mt-5">
        <label htmlFor="workspace-search-query" className="sr-only">Search this workspace</label>
        <div className="flex flex-col gap-2 sm:flex-row"><input id="workspace-search-query" value={query} onChange={(event) => updateQuery(event.target.value)} maxLength={500} placeholder="Ask a question or describe what you want to find…" className="min-h-12 min-w-0 flex-1 rounded-xl border border-[#dfe5dc] bg-white px-4 py-3 text-sm outline-none focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10"/><button type="submit" disabled={isLoading || !query.trim() || !selectedTypes.length} className="min-h-12 rounded-xl bg-[#005b32] px-6 text-sm font-semibold text-white hover:bg-[#004928] disabled:cursor-not-allowed disabled:opacity-50">{isLoading ? 'Searching…' : 'Search'}</button></div>
        <fieldset className="mt-4"><legend className="mb-2 text-xs font-semibold text-[#526255]">Search in</legend><div className="flex flex-wrap gap-2">{filters.map((filter) => <label key={filter.value} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs ${selectedTypes.includes(filter.value) ? 'border-[#b8ceb7] bg-[#f0f5ed] text-[#315d3d]' : 'border-[#e3e8e1] text-[#7b887b]'}`}><input type="checkbox" checked={selectedTypes.includes(filter.value)} onChange={() => { invalidateCurrentSearch(); toggle(filter.value) }} className="accent-[#005b32]"/>{filter.label}</label>)}</div></fieldset>
        <label className="mt-4 inline-flex items-center gap-2 text-xs text-[#718073]"><input type="checkbox" checked={synthesize} onChange={(event) => setSynthesize(event.target.checked)} className="accent-[#005b32]"/>Generate a cited AI answer when Gemini is available</label>
      </form>
    </header>
    {isLoading && <div role="status" className="rounded-xl border border-[#e1e7dc] bg-white p-5 text-sm text-[#718073]"><span className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-[#cbd8c9] border-t-[#005b32] align-middle"/>Searching workspace content…</div>}
    {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#efd4d0] bg-[#fff5f3] p-4 text-sm text-[#943d34]"><span>{error}</span>{errorRetryable && <button type="button" onClick={retry} disabled={isLoading} className="font-semibold underline">Retry</button>}</div>}
    {answerNotice && !error && <p role="status" className="rounded-xl border border-[#eadfbe] bg-[#fffaf0] px-4 py-3 text-sm text-[#796125]">{answerNotice} Search results are still available.</p>}
    {!isLoading && !error && results.length === 0 && <section className="rounded-2xl border border-dashed border-[#dce5d9] bg-[#fffefa] p-6"><h2 className="text-sm font-semibold text-[#435548]">{query ? 'No matching results' : 'Try a search'}</h2><p className="mt-1 text-sm text-[#839083]">{query ? 'Try different words or include more content types.' : 'Search by topic, decision, project name, or task.'}</p>{!query && <div className="mt-4 flex flex-wrap gap-2">{suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => { setQuery(suggestion); void runSearch(suggestion) }} className="rounded-full border border-[#dfe6dc] bg-white px-3 py-2 text-left text-xs text-[#526255] hover:border-[#b8ceb7]">{suggestion}</button>)}</div>}</section>}
    {answer && <section className="rounded-2xl border border-[#cbdcc9] bg-[#f5f8f2] p-5" aria-label="AI answer"><h2 className="text-sm font-semibold text-[#315d3d]">AI answer</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#435548]">{answer}</p><p className="mt-2 text-[10px] text-[#819082]">Answer based on the retrieved results below. Citations refer to result numbers.</p></section>}
    {results.length > 0 && <section aria-label="Search results" className="space-y-3">{results.map((result, index) => <article key={`${result.type}-${result.title}-${index}`} className="rounded-2xl border border-[#e1e7dc] bg-[#fffefa] p-4 sm:p-5"><div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="rounded-full bg-[#eff3eb] px-2.5 py-1 text-[10px] font-semibold capitalize text-[#58765d]">{result.type.replace('-', ' ')}</span><span className="text-[10px] text-[#819082]">Keyword match</span></div><time className="text-[10px] text-[#899488]" dateTime={result.sourceDate}>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(result.sourceDate))}</time></div><button type="button" onClick={() => onOpenSource(result.navigation.section, result.navigation.id)} className="mt-3 text-left font-semibold text-[#26382d] hover:text-[#005b32] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]">[{index + 1}] {result.title}</button>{result.projectName && <p className="mt-1 text-[11px] text-[#819082]">Project: {result.projectName}</p>}<p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#59685b]">{result.excerpt}</p><p className="mt-2 text-[10px] text-[#9aa398]">{result.score >= 0.75 ? 'Strong match' : result.score >= 0.45 ? 'Good match' : 'Possible match'}</p></article>)}</section>}
    <p className="text-center text-[10px] text-[#9aa398]">Search is limited to content you can access in this workspace. Private AI conversations are not searched.</p>
  </main>
}
