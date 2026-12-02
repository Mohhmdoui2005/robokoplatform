import type { TeamStatus } from '../types'
import { invokeAdmin } from './adminApi'
import { supabase } from './supabase'

export type TeamOption = {
  id: string
  name: string
  status: TeamStatus
}

export type AdminTeam = {
  id: string
  name: string
  status: TeamStatus
  level: number | null
  createdAt: string
  loginCode: string | null
  pin: string | null
  userId: string | null
  matchesPlayed: number
  matchesUnplayed: number
  hasMatches: boolean
  hasAccount: boolean
}

export type CreatedTeam = {
  teamId: string
  name: string
  code: string
  pin: string
}

export type ImportRow = {
  name: string
  code?: string
}

export type ImportResult =
  | ({ ok: true; index: number } & CreatedTeam)
  | {
      ok: false
      index: number
      name: string
      error: { code: string; message: string }
    }

export type WithdrawResult = {
  applied: boolean
  needs_confirmation: boolean
  finished_kept: number
  walkovers: number
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

/** The small team list used by the match editor. */
export async function fetchTeamOptions(): Promise<TeamOption[]> {
  const { data, error } = await supabase
    .from('teams')
    .select('id, name, status')
    .order('name')

  throwIfError(error)

  return (data ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    status: row.status as TeamStatus,
  }))
}

/**
 * Organizers move a team through check-in and inspection. The database write
 * guard allows exactly these four statuses for non-admin staff.
 */
export type OrganizerTeamStatus = Extract<
  TeamStatus,
  'present' | 'inspected' | 'failed_inspection' | 'absent'
>

export async function updateTeamStatus(
  teamId: string,
  status: OrganizerTeamStatus,
): Promise<void> {
  const { error } = await supabase
    .from('teams')
    .update({ status })
    .eq('id', teamId)

  throwIfError(error)
}

/**
 * One read for the admin tables: teams, their stored login, whether a login
 * exists, and how many matches they have. All of this is admin-readable only;
 * the credential row is protected by RLS.
 */
export async function fetchAdminTeams(): Promise<AdminTeam[]> {
  const [teamsResult, credentialsResult, matchesResult, profilesResult] =
    await Promise.all([
      supabase
        .from('teams')
        .select('id, name, status, level, created_at')
        .order('name'),
      supabase
        .from('team_credentials')
        .select('team_id, user_id, login_code, pin'),
      supabase.from('matches').select('team_a_id, team_b_id, status'),
      supabase
        .from('profiles')
        .select('id, team_id')
        .eq('role', 'participant'),
    ])

  throwIfError(teamsResult.error)
  throwIfError(credentialsResult.error)
  throwIfError(matchesResult.error)
  throwIfError(profilesResult.error)

  const credentials = new Map(
    (credentialsResult.data ?? []).map((row) => [row.team_id as string, row]),
  )
  const profiles = new Map(
    (profilesResult.data ?? [])
      .filter((row) => row.team_id)
      .map((row) => [row.team_id as string, row.id as string]),
  )

  const played = new Map<string, number>()
  const unplayed = new Map<string, number>()
  for (const match of matchesResult.data ?? []) {
    const teams = [match.team_a_id as string, match.team_b_id as string]
    for (const teamId of teams) {
      if (match.status === 'finished') {
        played.set(teamId, (played.get(teamId) ?? 0) + 1)
      } else {
        unplayed.set(teamId, (unplayed.get(teamId) ?? 0) + 1)
      }
    }
  }

  return (teamsResult.data ?? []).map((row) => {
    const credential = credentials.get(row.id)
    const userId =
      (credential?.user_id as string | undefined) ?? profiles.get(row.id) ?? null
    const playedCount = played.get(row.id) ?? 0
    const unplayedCount = unplayed.get(row.id) ?? 0

    return {
      id: row.id,
      name: row.name,
      status: row.status as TeamStatus,
      level: row.level,
      createdAt: row.created_at,
      loginCode: (credential?.login_code as string | undefined) ?? null,
      pin: (credential?.pin as string | undefined) ?? null,
      userId,
      matchesPlayed: playedCount,
      matchesUnplayed: unplayedCount,
      hasMatches: playedCount + unplayedCount > 0,
      hasAccount: Boolean(userId),
    }
  })
}

export function createTeam(name: string) {
  return invokeAdmin<CreatedTeam>('create_team', { name })
}

export function updateTeam(teamId: string, name: string) {
  return invokeAdmin<null>('update_team', { teamId, name })
}

export function deleteTeam(teamId: string) {
  return invokeAdmin<null>('delete_team', { teamId })
}

export function withdrawTeam(
  teamId: string,
  status: 'withdrawn' | 'disqualified',
  confirm: boolean,
) {
  return invokeAdmin<WithdrawResult>('withdraw_team', {
    teamId,
    status,
    confirm,
  })
}

export function importTeams(rows: ImportRow[]) {
  return invokeAdmin<{ results: ImportResult[] }>('import_teams', { rows })
}
