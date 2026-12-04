import { useEffect, useState, type FormEvent } from 'react'
import { ApiError } from '../lib/api'
import { useAuth } from '../contexts/useAuth'
import { SyncSpaceLogo } from './SyncSpaceLogo'

interface ProfilePageProps {
  onNavigate: (path: string) => void
}

interface ProfileErrors {
  name?: string
  bio?: string
  avatar?: string
}

function getErrorMessage(error: unknown) {
  if (error instanceof ApiError) return error.message
  return 'Something went wrong. Please try again.'
}

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || 'S'
}

export function ProfilePage({ onNavigate }: ProfilePageProps) {
  const { user, refreshUser, updateProfile } = useAuth()
  const [isLoading, setIsLoading] = useState(true)
  const [isEditing, setIsEditing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [name, setName] = useState('')
  const [bio, setBio] = useState('')
  const [avatar, setAvatar] = useState('')
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [errors, setErrors] = useState<ProfileErrors>({})
  const [apiError, setApiError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')

  useEffect(() => {
    let isCurrent = true
    void refreshUser()
      .catch((error: unknown) => {
        if (isCurrent) setApiError(getErrorMessage(error))
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false)
      })
    return () => {
      isCurrent = false
    }
  }, [refreshUser])

  const beginEditing = () => {
    setName(user?.name ?? '')
    setBio(user?.bio ?? '')
    setAvatar(user?.avatar ?? '')
    setErrors({})
    setApiError('')
    setSuccessMessage('')
    setIsEditing(true)
  }

  const cancelEditing = () => {
    setIsEditing(false)
    setErrors({})
    setApiError('')
  }

  const validate = (): ProfileErrors => {
    const nextErrors: ProfileErrors = {}
    if (!name.trim()) nextErrors.name = 'Name cannot be empty.'
    else if (name.trim().length > 100) nextErrors.name = 'Name must be 100 characters or fewer.'
    if (bio.length > 500) nextErrors.bio = 'Bio must be 500 characters or fewer.'
    if (avatar.trim()) {
      try {
        const parsedAvatar = new URL(avatar.trim())
        if (parsedAvatar.protocol !== 'https:' || parsedAvatar.username || parsedAvatar.password) {
          nextErrors.avatar = 'Enter a valid HTTPS image URL.'
        }
      } catch {
        nextErrors.avatar = 'Enter a valid HTTPS image URL.'
      }
      if (avatar.trim().length > 2048) nextErrors.avatar = 'Image URL must be 2048 characters or fewer.'
    }
    return nextErrors
  }

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validate()
    setErrors(nextErrors)
    setApiError('')
    setSuccessMessage('')
    if (Object.keys(nextErrors).length > 0) return

    setIsSaving(true)
    try {
      const response = await updateProfile({
        name: name.trim(),
        bio: bio.trim(),
        avatar: avatar.trim(),
      })
      setAvatarFailed(false)
      setSuccessMessage(response.message)
      setIsEditing(false)
    } catch (error) {
      setApiError(getErrorMessage(error))
    } finally {
      setIsSaving(false)
    }
  }

  const hasAvatar = Boolean(user?.avatar && !avatarFailed)

  return (
    <main className="min-h-screen bg-[#f8f7ef] px-5 py-8 text-[#17251d] sm:px-8">
      <div className="mx-auto max-w-[960px]">
        <header className="flex items-center justify-between border-b border-[#dde3d8] pb-5">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            aria-label="SyncSpace home"
            className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#005b32]"
          >
            <SyncSpaceLogo />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/dashboard')}
            className="text-sm font-medium text-[#637267] transition-colors hover:text-[#005b32]"
          >
            Back to workspace
          </button>
        </header>

        <section className="mx-auto mt-10 max-w-[720px] rounded-[1.75rem] border border-[#e2e6dc] bg-[#fffefa] p-6 shadow-[0_18px_55px_rgba(35,55,39,0.06)] sm:mt-14 sm:p-10">
          <div className="flex flex-col gap-5 border-b border-[#e6e9e1] pb-7 sm:flex-row sm:items-center">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#d5e0d3] bg-[#e6eee3] text-xl font-semibold text-[#005b32]">
              {hasAvatar ? (
                <img
                  src={user?.avatar ?? undefined}
                  alt={`${user?.name ?? 'User'} profile`}
                  className="h-full w-full object-cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <span aria-label="Default profile picture">{getInitials(user?.name ?? '')}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold tracking-[0.14em] text-[#005b32] uppercase">Account profile</p>
              <h1 className="font-display mt-1 text-2xl font-semibold tracking-[-0.03em] sm:text-3xl">Your profile</h1>
              <p className="mt-1 text-sm text-[#637267]">Manage how you appear in your shared workspace.</p>
            </div>
            {!isEditing && (
              <button
                type="button"
                onClick={beginEditing}
                disabled={isLoading || !user}
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-[#005b32] px-5 text-sm font-medium text-white transition hover:bg-[#004928] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005b32] disabled:cursor-wait disabled:opacity-60"
              >
                Edit profile
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="flex min-h-52 items-center justify-center text-sm text-[#637267]" role="status">
              <span className="inline-flex items-center gap-3">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#005b32]/20 border-t-[#005b32]" aria-hidden="true" />
                Loading profile...
              </span>
            </div>
          ) : apiError && !isEditing ? (
            <p role="alert" className="mt-7 rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-4 py-3 text-sm text-[#943d34]">
              {apiError}
            </p>
          ) : isEditing ? (
            <form className="mt-7 space-y-5" onSubmit={handleSave} noValidate>
              <div className="space-y-1.5">
                <label htmlFor="profile-name" className="block text-sm font-medium text-[#26382d]">Full name</label>
                <input
                  id="profile-name"
                  name="name"
                  autoComplete="name"
                  maxLength={100}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? 'profile-name-error' : undefined}
                  className={`h-12 w-full rounded-xl border bg-white px-4 text-sm text-[#17251d] outline-none transition focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10 ${errors.name ? 'border-[#b5473c]' : 'border-[#dfe5dc]'}`}
                />
                {errors.name && <p id="profile-name-error" className="text-xs text-[#a33c33]">{errors.name}</p>}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-email" className="block text-sm font-medium text-[#26382d]">Email address</label>
                <input
                  id="profile-email"
                  type="email"
                  value={user?.email ?? ''}
                  readOnly
                  className="h-12 w-full cursor-not-allowed rounded-xl border border-[#e3e7df] bg-[#f5f5ef] px-4 text-sm text-[#788579]"
                />
                <p className="text-xs text-[#788579]">Email changes are not available here.</p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-bio" className="block text-sm font-medium text-[#26382d]">Bio</label>
                <textarea
                  id="profile-bio"
                  name="bio"
                  rows={4}
                  maxLength={500}
                  value={bio}
                  onChange={(event) => setBio(event.target.value)}
                  aria-invalid={Boolean(errors.bio)}
                  aria-describedby={errors.bio ? 'profile-bio-error' : 'profile-bio-count'}
                  placeholder="A little about you and what you work on..."
                  className={`w-full resize-y rounded-xl border bg-white px-4 py-3 text-sm leading-relaxed text-[#17251d] outline-none transition placeholder:text-[#9aa49a] focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10 ${errors.bio ? 'border-[#b5473c]' : 'border-[#dfe5dc]'}`}
                />
                {errors.bio ? (
                  <p id="profile-bio-error" className="text-xs text-[#a33c33]">{errors.bio}</p>
                ) : (
                  <p id="profile-bio-count" className="text-right text-xs text-[#788579]">{bio.length}/500</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="profile-avatar" className="block text-sm font-medium text-[#26382d]">Profile picture URL</label>
                <input
                  id="profile-avatar"
                  name="avatar"
                  type="url"
                  inputMode="url"
                  maxLength={2048}
                  value={avatar}
                  onChange={(event) => setAvatar(event.target.value)}
                  aria-invalid={Boolean(errors.avatar)}
                  aria-describedby={errors.avatar ? 'profile-avatar-error' : 'profile-avatar-help'}
                  placeholder="https://example.com/photo.jpg"
                  className={`h-12 w-full rounded-xl border bg-white px-4 text-sm text-[#17251d] outline-none transition placeholder:text-[#9aa49a] focus:border-[#005b32] focus:ring-4 focus:ring-[#005b32]/10 ${errors.avatar ? 'border-[#b5473c]' : 'border-[#dfe5dc]'}`}
                />
                {errors.avatar ? (
                  <p id="profile-avatar-error" className="text-xs text-[#a33c33]">{errors.avatar}</p>
                ) : (
                  <p id="profile-avatar-help" className="text-xs text-[#788579]">Use a secure HTTPS image URL. Leave blank to remove your picture.</p>
                )}
              </div>

              {apiError && (
                <p role="alert" className="rounded-xl border border-[#efd4d0] bg-[#fff5f3] px-4 py-3 text-sm text-[#943d34]">
                  {apiError}
                </p>
              )}

              <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={cancelEditing}
                  disabled={isSaving}
                  className="inline-flex h-11 items-center justify-center rounded-full border border-[#d5ddd2] bg-white px-5 text-sm font-medium text-[#26382d] transition hover:border-[#c3ccbd] disabled:opacity-60"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#005b32] px-5 text-sm font-medium text-white transition hover:bg-[#004928] disabled:cursor-wait disabled:opacity-65"
                >
                  {isSaving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
                  {isSaving ? 'Saving changes...' : 'Save changes'}
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-7 space-y-6">
              {successMessage && (
                <p role="status" className="rounded-xl border border-[#cfe0cf] bg-[#f1f7ef] px-4 py-3 text-sm text-[#285d38]">
                  {successMessage}
                </p>
              )}
              <div>
                <p className="text-xs font-semibold tracking-wide text-[#788579] uppercase">Full name</p>
                <p className="mt-1 text-base font-medium text-[#17251d]">{user?.name}</p>
              </div>
              <div>
                <p className="text-xs font-semibold tracking-wide text-[#788579] uppercase">Email address</p>
                <p className="mt-1 text-sm text-[#26382d]">{user?.email}</p>
              </div>
              <div>
                <p className="text-xs font-semibold tracking-wide text-[#788579] uppercase">Bio</p>
                <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-[#637267]">{user?.bio || 'No bio added yet.'}</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
