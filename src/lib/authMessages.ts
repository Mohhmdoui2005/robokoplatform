import type { AuthError } from '@supabase/supabase-js'

export type SignInMode = 'badge' | 'email'

/**
 * Turns a Supabase auth error into something a participant or judge can act on.
 * Bad credentials stay deliberately vague so the form never confirms which
 * half was wrong.
 */
export function describeAuthError(
  error: AuthError,
  mode: SignInMode,
): string {
  if (error.status === 0) {
    return 'Cannot reach the server. Check your connection and try again.'
  }

  switch (error.code) {
    case 'invalid_credentials':
    case 'invalid_grant':
      return mode === 'badge'
        ? 'That badge code or PIN is not correct. Check both and try again.'
        : 'That email or password is not correct.'
    case 'email_not_confirmed':
      return 'This account has not been confirmed yet. Ask the admin to confirm it.'
    case 'user_banned':
      return 'This account is disabled. Ask the admin to re-enable it.'
    case 'over_request_rate_limit':
    case 'too_many_requests':
      return 'Too many sign-in attempts. Wait a minute, then try again.'
    case 'weak_password':
      return 'That password is too short for this project.'
    default:
      return error.message || 'Sign-in failed. Try again.'
  }
}
