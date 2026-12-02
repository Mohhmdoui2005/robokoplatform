import { invokeAdmin } from './adminApi'
import { supabase } from './supabase'

export type CreatedAccount = {
  teamId: string
  name: string
  code: string
  pin: string
}

export type BulkAccountResult =
  | ({ ok: true } & CreatedAccount)
  | {
      ok: false
      teamId: string
      name: string
      code: null
      pin: null
      error: { code: string; message: string }
    }

export type StaffAccount = {
  userId: string
  email: string
  password: string
  role: 'jury' | 'organizer'
  arenaId: string | null
}

/** Resets a team PIN and returns the new code/PIN for printing. */
export function resetPin(teamId: string) {
  return invokeAdmin<{ teamId: string; code: string; pin: string }>(
    'reset_pin',
    { teamId },
  )
}

/**
 * Creates logins for teams that do not have one. Passing ids limits the batch.
 * The Edge Function skips teams that already have an account.
 */
export function bulkCreateAccounts(teamIds?: string[]) {
  return invokeAdmin<{ results: BulkAccountResult[] }>(
    'bulk_create_accounts',
    teamIds ? { teamIds } : {},
  )
}

/** Creates a jury or organizer account. Returns the generated password (shown once). */
export function createStaffAccount(
  email: string,
  name: string,
  role: 'jury' | 'organizer',
  arenaId?: string | null
) {
  return invokeAdmin<StaffAccount>('create_staff', { email, name, role, arenaId })
}

export type StaffRow = {
  id: string
  role: 'jury' | 'organizer'
  displayName: string
  arenaId: string | null
}

/** Lists all jury and organizer profiles (admins only can read these rows). */
export async function fetchStaffAccounts(): Promise<StaffRow[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, role, display_name, arena_id')
    .in('role', ['jury', 'organizer'])
    .order('display_name')

  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.id as string,
    role: row.role as 'jury' | 'organizer',
    displayName: row.display_name as string,
    arenaId: (row.arena_id as string | null) ?? null,
  }))
}
