/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthProvider'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import {
  isValidBadgeCode,
  normalizeBadgeCode,
  signInWithBadge,
  signInWithEmail,
} from '../../data/auth'
import { describeAuthError } from '../../lib/authMessages'
import { roleHome } from '../../lib/roles'

const fieldClasses =
  'mt-1 block min-h-11 w-full rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-base text-ink-900 placeholder:text-ink-400 focus:border-brand-600'

function BrandHeader() {
  return (
    <header className="lg:pr-6">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="h-3 w-3 rotate-45 bg-brand-600" />
        <p className="font-display text-xl uppercase text-brand-700">
          Roboko
        </p>
      </div>
      <h1
        aria-label="Competition platform"
        className="mt-4 font-display text-4xl uppercase leading-[0.95] text-ink-900 sm:text-5xl"
      >
        Competition
        <br />
        platform
      </h1>
      <p className="mt-3 text-sm font-semibold text-gold-700">
        IEEE ENP SB · Sumo robotics · 2026
      </p>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-ink-600">
        Sign in with the code on your badge, or with your email and password.
        Everyone lands in their own area: admin, organizer, jury, or team.
      </p>
      <Link
        to="/screen"
        className="mt-6 inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline decoration-gold-400 decoration-2 underline-offset-4 hover:text-brand-800"
      >
        View the public screen →
      </Link>
    </header>
  )
}

export function LoginPage() {
  const { state, clearNotice, retry } = useAuth()
  const [searchParams] = useSearchParams()

  const [identifier, setIdentifier] = useState(
    () => searchParams.get('code') ?? '',
  )
  const [secret, setSecret] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<
    'identifier' | 'secret' | null
  >(null)

  const identifierRef = useRef<HTMLInputElement>(null)
  const secretRef = useRef<HTMLInputElement>(null)

  const hasPrefilledCode = Boolean(searchParams.get('code'))
  const usesEmail = identifier.includes('@')

  // A badge QR opens /login?code=…, so the only thing left is the PIN.
  useEffect(() => {
    if (hasPrefilledCode && state.status === 'signed_out') {
      secretRef.current?.focus()
    }
  }, [hasPrefilledCode, state.status])

  useEffect(() => {
    if (state.status === 'signed_out' || state.status === 'error') {
      setPending(false)
    }
  }, [state.status])

  if (state.status === 'loading') {
    return (
      <main className="flex min-h-screen items-center justify-center px-4">
        <LoadingState label="Loading…" />
      </main>
    )
  }

  if (state.status === 'signed_in') {
    return <Navigate to={roleHome[state.profile.role]} replace />
  }

  if (state.status === 'error') {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-md items-center px-4">
        <ErrorState
          title="Session check failed"
          message={state.message}
          onRetry={retry}
        />
      </main>
    )
  }

  const notice = state.notice

  function fail(
    message: string,
    fieldName: 'identifier' | 'secret',
    field: typeof identifierRef,
  ) {
    setError(message)
    setErrorField(fieldName)
    field.current?.focus()
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setErrorField(null)
    clearNotice()

    const trimmed = identifier.trim()
    const emailMode = trimmed.includes('@')

    if (!trimmed) {
      fail(
        'Enter the code from your badge, or your email address.',
        'identifier',
        identifierRef,
      )
      return
    }

    if (emailMode) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
        fail('Enter a valid email address.', 'identifier', identifierRef)
        return
      }
      if (!secret) {
        fail('Enter your password.', 'secret', secretRef)
        return
      }

      setPending(true)
      const { error: authError } = await signInWithEmail(trimmed, secret)
      if (authError) {
        setError(describeAuthError(authError, 'email'))
        setErrorField('secret')
        setPending(false)
        secretRef.current?.focus()
      }
      return
    }

    const normalized = normalizeBadgeCode(trimmed)

    if (!isValidBadgeCode(normalized)) {
      fail(
        'Badge codes use letters, numbers and hyphens, like SHOGUN-01.',
        'identifier',
        identifierRef,
      )
      return
    }
    if (!/^\d{6}$/.test(secret)) {
      fail('Your PIN is the 6 digits on your badge.', 'secret', secretRef)
      return
    }

    setPending(true)
    const { error: authError } = await signInWithBadge(normalized, secret)
    if (authError) {
      setError(describeAuthError(authError, 'badge'))
      setErrorField('secret')
      setPending(false)
      secretRef.current?.focus()
    }
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto grid w-full max-w-5xl gap-8 px-4 py-8 sm:px-6 sm:py-12 lg:min-h-screen lg:grid-cols-[1.05fr_1fr] lg:content-center lg:items-center lg:gap-12 lg:py-16">
        <BrandHeader />

        <section aria-labelledby="sign-in-heading">
          <Card
            title={<span id="sign-in-heading">Your account</span>}
          >
            {notice && (
              <p
                role="status"
                className="mb-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800"
              >
                {notice === 'expired'
                  ? 'Your session ended. Sign in again to continue.'
                  : 'This account has no role yet. Ask the admin to finish setting it up.'}
              </p>
            )}

            <form className="mt-1 space-y-4" onSubmit={handleSubmit} noValidate>
              <div>
                <label
                  htmlFor="identifier"
                  className="text-sm font-semibold text-ink-700"
                >
                  Badge code or email
                </label>
                <input
                  ref={identifierRef}
                  id="identifier"
                  name="identifier"
                  type="text"
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  autoComplete="username"
                  autoCapitalize={usesEmail ? 'none' : 'characters'}
                  spellCheck={false}
                  placeholder="Team code, e.g. SHOGUN-01"
                  aria-invalid={errorField === 'identifier' ? true : undefined}
                  aria-describedby="identifier-help"
                  className={`${fieldClasses} font-mono`}
                />
                <p id="identifier-help" className="mt-1 text-xs text-ink-500">
                  Teams, jury and organizers use the code on the badge. Admins
                  use their email.
                </p>
              </div>

              <div>
                <label
                  htmlFor="secret"
                  className="text-sm font-semibold text-ink-700"
                >
                  {usesEmail ? 'Password' : 'PIN'}
                </label>
                <input
                  ref={secretRef}
                  id="secret"
                  name="secret"
                  type="password"
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                  autoComplete="current-password"
                  inputMode={usesEmail ? 'text' : 'numeric'}
                  placeholder={usesEmail ? 'Your password' : '6 digits'}
                  aria-invalid={errorField === 'secret' ? true : undefined}
                  aria-describedby="secret-help"
                  className={`${fieldClasses} font-mono`}
                />
                <p id="secret-help" className="mt-1 text-xs text-ink-500">
                  {usesEmail
                    ? 'Your account password.'
                    : 'The 6-digit PIN printed with your badge.'}
                </p>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800"
                >
                  {error}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={pending}>
                {pending ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>

            <p className="mt-4 border-t border-cream-200 pt-3 text-xs leading-relaxed text-ink-500">
              Lost your badge? Ask an organizer to reprint it. Your PIN is
              still required, so a photographed badge is not enough. The public
              screen needs no account.
            </p>
          </Card>
        </section>
      </div>
    </main>
  )
}
