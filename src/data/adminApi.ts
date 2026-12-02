import { supabase } from './supabase'

/**
 * One error type for the admin Edge Function. `code` is the stable token from
 * the function (HAS_MATCHES, NAME_TAKEN, …) so the UI can branch on it.
 */
export class AdminApiError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'AdminApiError'
    this.code = code
  }
}

type EdgeResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: string; message: string } }

type JsonContext = { json: () => Promise<unknown> }

/**
 * Calls the privileged admin-teams function with the signed-in admin's JWT.
 * Operational failures are returned as JSON; the wrapper turns them into
 * AdminApiError so pages can show the message next to the action.
 */
export async function invokeAdmin<T>(
  action: string,
  payload: Record<string, unknown> = {},
): Promise<T> {
  const { data, error } = await supabase.functions.invoke<EdgeResponse<T>>(
    'admin-teams',
    { body: { action, ...payload } },
  )

  if (error) {
    const context = (error as { context?: JsonContext }).context
    if (context) {
      try {
        const body = (await context.json()) as EdgeResponse<T>
        if (body.ok === false) {
          throw new AdminApiError(body.error.code, body.error.message)
        }
        if (body.ok === true) return body.data
      } catch (parseError) {
        if (parseError instanceof AdminApiError) throw parseError
      }
    }

    throw new AdminApiError(
      'FUNCTION_ERROR',
      'The admin service could not be reached. Check that the admin-teams function is deployed.',
    )
  }

  if (!data) {
    throw new AdminApiError(
      'EMPTY_RESPONSE',
      'The admin service returned an empty response.',
    )
  }
  if (!data.ok) {
    throw new AdminApiError(data.error.code, data.error.message)
  }

  return data.data
}
