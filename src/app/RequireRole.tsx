import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { ErrorState } from '../components/ui/ErrorState'
import { LoadingState } from '../components/ui/LoadingState'
import { roleHome } from '../lib/roles'

/**
 * Guards every role area.
 *
 * This is convenience, not security: the database policies already refuse
 * writes from the wrong role. Here we only make sure a signed-in user is sent
 * to their own area instead of seeing a page they cannot use.
 */
export function RequireRole() {
  const { state, retry } = useAuth()
  const location = useLocation()

  if (state.status === 'loading') {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16">
        <LoadingState label="Checking your session…" />
      </div>
    )
  }

  if (state.status === 'error') {
    return (
      <div className="mx-auto w-full max-w-md px-4 py-16">
        <ErrorState
          title="Session check failed"
          message={state.message}
          onRetry={retry}
        />
      </div>
    )
  }

  if (state.status === 'signed_out') {
    return <Navigate to="/login" replace />
  }

  const home = roleHome[state.profile.role]
  const section = `/${location.pathname.split('/')[1] ?? ''}`

  if (section !== home) {
    return <Navigate to={home} replace />
  }

  return <Outlet />
}
