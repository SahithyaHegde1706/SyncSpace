import { useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { ApiError, login, signup } from '../lib/api'
import { SyncSpaceLogo } from './SyncSpaceLogo'

type AuthMode = 'signup' | 'login'
type FieldErrors = Partial<Record<'name' | 'email' | 'password' | 'confirmPassword', string>>

interface AuthPageProps {
  mode: AuthMode
  onNavigate: (path: string) => void
}

interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string
  error?: string
}

function TextField({ label, error, id, className = '', ...props }: TextFieldProps) {
  const inputId = id ?? props.name
  const errorId = `${inputId}-error`

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-[#26382d]">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? errorId : undefined}
        className={`h-12 w-full rounded-xl border bg-white px-4 text-[15px] text-[#17251d] outline-none transition placeholder:text-[#9aa49a] focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10 ${error ? 'border-[#b5473c]' : 'border-[#dfe5dc]'} ${className}`}
        {...props}
      />
      {error && <p id={errorId} className="text-xs text-[#a33c33]">{error}</p>}
    </div>
  )
}

function PasswordField({
  label,
  error,
  id,
  ...props
}: Omit<TextFieldProps, 'type'>) {
  const [visible, setVisible] = useState(false)
  const inputId = id ?? props.name
  const errorId = `${inputId}-error`

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-[#26382d]">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={visible ? 'text' : 'password'}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          className={`h-12 w-full rounded-xl border bg-white px-4 pr-16 text-[15px] text-[#17251d] outline-none transition placeholder:text-[#9aa49a] focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10 ${error ? 'border-[#b5473c]' : 'border-[#dfe5dc]'}`}
          {...props}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          aria-pressed={visible}
          className="absolute inset-y-0 right-3 my-auto h-8 rounded-md px-2 text-xs font-semibold text-[#637267] hover:text-[#005b32] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#005b32]"
        >
          {visible ? 'Hide' : 'Show'}
        </button>
      </div>
      {error && <p id={errorId} className="text-xs text-[#a33c33]">{error}</p>}
    </div>
  )
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function getErrorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Please try again.'
}

export function AuthPage({ mode, onNavigate }: AuthPageProps) {
  const isSignup = mode === 'signup'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [apiError, setApiError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const validate = (): FieldErrors => {
    const nextErrors: FieldErrors = {}
    if (isSignup && !name.trim()) nextErrors.name = 'Please enter your full name.'
    if (!email.trim()) nextErrors.email = 'Please enter your email address.'
    else if (!isValidEmail(email.trim())) nextErrors.email = 'Enter a valid email address.'
    if (!password) nextErrors.password = 'Please enter your password.'
    else if (isSignup && password.length < 8) nextErrors.password = 'Use at least 8 characters.'
    if (isSignup && !confirmPassword) nextErrors.confirmPassword = 'Please confirm your password.'
    else if (isSignup && password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.'
    }
    return nextErrors
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validate()
    setErrors(nextErrors)
    setApiError('')
    setSuccessMessage('')
    if (Object.keys(nextErrors).length > 0) return

    setIsSubmitting(true)
    try {
      const response = isSignup
        ? await signup({ name: name.trim(), email: email.trim(), password })
        : await login({ email: email.trim(), password })
      setSuccessMessage(response.message)
    } catch (error) {
      setApiError(getErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  const switchPath = isSignup ? '/login' : '/signup'

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#f8f7ef] px-5 py-8 text-[#17251d] sm:px-8 sm:py-10">
      <div className="syncspace-dot-texture pointer-events-none absolute inset-0 opacity-50" aria-hidden="true" />
      <div className="pointer-events-none absolute -top-48 -left-40 h-[26rem] w-[26rem] rounded-full bg-[#dbe7d5]/55 blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -right-40 -bottom-52 h-[30rem] w-[30rem] rounded-full bg-[#e7e4d1]/70 blur-3xl" aria-hidden="true" />

      <div className="relative z-10 mx-auto flex min-h-[calc(100vh-5rem)] max-w-[1120px] flex-col">
        <header className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="Back to SyncSpace home"
            className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#005b32]"
          >
            <SyncSpaceLogo />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="text-sm font-medium text-[#637267] transition-colors hover:text-[#005b32]"
          >
            Back to home
          </button>
        </header>

        <div className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[1fr_440px] lg:gap-20 lg:py-16">
          <section className="hidden max-w-[500px] lg:block">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#d9e2d5] bg-white/70 px-3.5 py-2 text-xs font-semibold tracking-wide text-[#005b32]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#005b32]" />
              A calmer way to work together
            </span>
            <h1 className="font-display mt-7 text-[3.4rem] leading-[1.08] font-semibold tracking-[-0.045em] text-[#17251d]">
              Make space for <span className="text-[#005b32]">good work.</span>
            </h1>
            <p className="mt-6 max-w-[440px] text-[17px] leading-8 text-[#637267]">
              Bring your team, projects, and ideas into one thoughtful workspace built for shared momentum.
            </p>
            <div className="mt-12 flex items-center gap-3 text-sm text-[#637267]">
              <div className="flex -space-x-2" aria-hidden="true">
                {['bg-[#b8cdb9]', 'bg-[#d9c9a8]', 'bg-[#bfd0cd]'].map((color, index) => (
                  <span key={color} className={`flex h-9 w-9 items-center justify-center rounded-full border-2 border-[#f8f7ef] ${color}`}>
                    <span className="h-2 w-2 rounded-full bg-[#005b32]/70" />
                    <span className="sr-only">Decorative profile {index + 1}</span>
                  </span>
                ))}
              </div>
              <span>One shared space. Better work, together.</span>
            </div>
          </section>

          <section className="mx-auto w-full max-w-[440px] rounded-[1.75rem] border border-white/80 bg-[#fffefa]/95 p-6 shadow-[0_22px_70px_rgba(35,55,39,0.09)] backdrop-blur sm:p-9">
            <div className="mb-7 lg:hidden">
              <p className="text-xs font-semibold tracking-[0.15em] text-[#005b32] uppercase">SyncSpace</p>
            </div>
            <p className="text-xs font-semibold tracking-[0.14em] text-[#005b32] uppercase">
              {isSignup ? 'Start collaborating' : 'Welcome back'}
            </p>
            <h2 className="font-display mt-2 text-[1.9rem] leading-tight font-semibold tracking-[-0.035em] text-[#17251d]">
              {isSignup ? 'Create your account' : 'Sign in to your space'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#637267]">
              {isSignup
                ? 'Set up your account and bring your team together.'
                : 'Pick up where you and your team left off.'}
            </p>

            <form className="mt-7 space-y-4.5" onSubmit={handleSubmit} noValidate>
              {isSignup && (
                <TextField
                  label="Full name"
                  name="name"
                  autoComplete="name"
                  placeholder="Your name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  error={errors.name}
                  required
                />
              )}
              <TextField
                label="Email address"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                error={errors.email}
                required
              />
              <PasswordField
                label="Password"
                name="password"
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                placeholder={isSignup ? 'At least 8 characters' : 'Enter your password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                error={errors.password}
                required
              />
              {isSignup && (
                <PasswordField
                  label="Confirm password"
                  name="confirmPassword"
                  autoComplete="new-password"
                  placeholder="Enter your password again"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  error={errors.confirmPassword}
                  required
                />
              )}

              {apiError && (
                <p role="alert" className="rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-4 py-3 text-sm text-[#943d34]">
                  {apiError}
                </p>
              )}
              {successMessage && (
                <p role="status" className="rounded-xl border border-[#cfe0cf] bg-[#f1f7ef] px-4 py-3 text-sm text-[#285d38]">
                  {successMessage}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#005b32] px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-[#004928] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32] disabled:cursor-wait disabled:opacity-65"
              >
                {isSubmitting && (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
                )}
                {isSubmitting ? (isSignup ? 'Creating account…' : 'Signing in…') : (isSignup ? 'Create account' : 'Sign in')}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-[#637267]">
              {isSignup ? 'Already have an account?' : 'New to SyncSpace?'}{' '}
              <button
                type="button"
                onClick={() => onNavigate(switchPath)}
                className="font-semibold text-[#005b32] underline decoration-[#005b32]/30 underline-offset-4 hover:decoration-[#005b32] focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32]"
              >
                {isSignup ? 'Sign in' : 'Create an account'}
              </button>
            </p>
          </section>
        </div>

        <footer className="flex flex-col items-center justify-between gap-2 border-t border-[#dfe4d8]/80 pt-5 text-xs text-[#788579] sm:flex-row">
          <span>© {new Date().getFullYear()} SyncSpace</span>
          <span>Thoughtful work starts together.</span>
        </footer>
      </div>
    </main>
  )
}
