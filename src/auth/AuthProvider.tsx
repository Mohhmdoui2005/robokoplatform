import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  fetchProfile,
  getSession,
  onAuthStateChange,
  signOut as signOutRequest,
  type Profile,
} from '../data/auth'

export type SignedOutNotice = 'expired' | 'no_profile'

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed_out'; notice: SignedOutNotice | null }
  | { status: 'signed_in'; profile: Profile }
  | { status: 'error'; message: string }

type AuthContextValue = {
  state: AuthState
  signOut: () => Promise<void>
  retry: () => void
  clearNotice: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

/**
 * Supabase removes an expired session before React mounts, so a reload cannot
 * tell "expired" from "never signed in". A tiny marker survives the reload and
 * lets the login page explain what happened. It holds no token or user data.
 */
const SESSION_MARKER = 'roboko.session-active'

function hadSession(): boolean {
  try {
    return window.localStorage.getItem(SESSION_MARKER) === '1'
  } catch {
    return false
  }
}

function rememberSession(active: boolean) {
  try {
    if (active) {
      window.localStorage.setItem(SESSION_MARKER, '1')
    } else {
      window.localStorage.removeItem(SESSION_MARKER)
    }
  } catch {
    // Storage can be unavailable (private mode, blocked cookies); the app
    // still works, it just cannot explain an expiry after a reload.
  }
}

/**
 * Holds the session and the matching profile row for the whole app.
 *
 * The profile is the single source of role truth: Supabase Auth only says who
 * the user is, `profiles.role` says what they may open. A signed-in user with
 * no profile (or an unknown role) is signed straight back out.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })
  const explicitSignOut = useRef(false)
  const requestId = useRef(0)
  const mounted = useRef(true)

  const loadProfile = useCallback(async (userId: string) => {
    const id = ++requestId.current

    try {
      const profile = await fetchProfile(userId)
      if (!mounted.current || id !== requestId.current) return

      if (!profile) {
        explicitSignOut.current = true
        requestId.current += 1
        rememberSession(false)
        setState({ status: 'signed_out', notice: 'no_profile' })
        void signOutRequest().catch((error) => {
          console.error(
            'Could not clear the session of an account without a profile.',
            error,
          )
        })
        return
      }

      rememberSession(true)
      setState({ status: 'signed_in', profile })
    } catch (error) {
      if (!mounted.current || id !== requestId.current) return
      console.error('Could not load the signed-in profile.', error)
      setState({
        status: 'error',
        message:
          'Your account could not be loaded. Check your connection and try again.',
      })
    }
  }, [])

  useEffect(() => {
    mounted.current = true

    const { data } = onAuthStateChange((event, session) => {
      // Supabase runs this callback while holding an auth lock; defer any
      // Supabase call (the profile fetch) to the next tick.
      window.setTimeout(() => {
        if (!mounted.current) return

        switch (event) {
          case 'INITIAL_SESSION':
          case 'SIGNED_IN':
          case 'TOKEN_REFRESHED':
          case 'USER_UPDATED':
            if (session?.user) {
              void loadProfile(session.user.id)
            } else {
              const expired = hadSession()
              rememberSession(false)
              setState({
                status: 'signed_out',
                notice: expired ? 'expired' : null,
              })
            }
            break

          case 'SIGNED_OUT': {
            const wasExplicit = explicitSignOut.current
            explicitSignOut.current = false
            requestId.current += 1
            rememberSession(false)
            setState((current) => {
              // A signed-in user without a profile was just signed out by
              // loadProfile; keep that explanation instead of "expired".
              if (
                current.status === 'signed_out' &&
                current.notice === 'no_profile'
              ) {
                return current
              }
              return { status: 'signed_out', notice: wasExplicit ? null : 'expired' }
            })
            break
          }

          default:
            break
        }
      }, 0)
    })

    return () => {
      mounted.current = false
      data.subscription.unsubscribe()
    }
  }, [loadProfile])

  const signOut = useCallback(async () => {
    explicitSignOut.current = true
    requestId.current += 1
    rememberSession(false)
    setState({ status: 'signed_out', notice: null })

    try {
      await signOutRequest()
    } catch (error) {
      console.error('The sign-out request failed.', error)
    }
  }, [])

  const retry = useCallback(() => {
    setState({ status: 'loading' })

    void (async () => {
      const { data, error } = await getSession()
      if (!mounted.current) return

      if (error || !data.session) {
        const expired = hadSession()
        rememberSession(false)
        setState({ status: 'signed_out', notice: expired ? 'expired' : null })
        return
      }

      await loadProfile(data.session.user.id)
    })()
  }, [loadProfile])

  const clearNotice = useCallback(() => {
    setState((current) =>
      current.status === 'signed_out' && current.notice
        ? { ...current, notice: null }
        : current,
    )
  }, [])

  const value = useMemo(
    () => ({ state, signOut, retry, clearNotice }),
    [state, signOut, retry, clearNotice],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext)
  if (!value) {
    throw new Error('useAuth must be used inside AuthProvider.')
  }
  return value
}
