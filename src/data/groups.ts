import { AdminApiError } from './adminApi'
import { supabase } from './supabase'
import { fetchTeamOptions, type TeamOption } from './teams'
import {
  computePhaseStandings,
  type PhaseStandings,
  type StandingMatchInput,
  type TeamInput,
} from '../lib/standings'

export type GroupDrawPreview = {
  groups: Array<{
    label: 'A' | 'B' | 'C' | 'D' | 'E'
    level1TeamId: string
    level2TeamId: string
    level3TeamId: string
  }>
  preview: true
  message: string
}

export type GroupDrawLockResult = {
  locked: true
  message: string
}

export type GroupMatchesResult = {
  matches_created: number
  message: string
}

export type GroupClearResult = {
  cleared: true
  message: string
}

export type Phase1LockResult = {
  locked: true
  levels_assigned: number
  message: string
}

export type GroupMatch = {
  id: string
  groupId: string | null
  groupLabel: string | null
  teamAId: string
  teamBId: string
  arenaId: string | null
  matchOrder: number
  status: string
}

export type GroupPhaseState = {
  teams: TeamOption[]
  phase1Locked: boolean
  standings: PhaseStandings
  drawLocked: boolean
  matchesCreated: boolean
  groupPhaseId: string | null
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

export async function lockPhase1(standingsJson: unknown): Promise<Phase1LockResult> {
  const { data, error } = await supabase.rpc('admin_lock_phase1_with_standings', {
    p_standings: standingsJson,
  })

  if (error) throw mapRpcError(error.message)
  return data as Phase1LockResult
}

export async function previewGroupDraw(): Promise<GroupDrawPreview> {
  const { data, error } = await supabase.rpc('admin_preview_group_draw')

  if (error) throw mapRpcError(error.message)
  return data as GroupDrawPreview
}

export async function lockGroupDraw(groups: unknown): Promise<GroupDrawLockResult> {
  const { data, error } = await supabase.rpc('admin_lock_group_draw', {
    p_groups: groups,
  })

  if (error) throw mapRpcError(error.message)
  return data as GroupDrawLockResult
}

export async function createGroupMatches(): Promise<GroupMatchesResult> {
  const { data, error } = await supabase.rpc('admin_create_group_matches')

  if (error) throw mapRpcError(error.message)
  return data as GroupMatchesResult
}

export async function clearGroupDraw(): Promise<GroupClearResult> {
  const { data, error } = await supabase.rpc('admin_clear_group_draw')

  if (error) throw mapRpcError(error.message)
  return data as GroupClearResult
}

/**
 * Everything the group page needs in one load: the team list, whether Phase 1
 * is locked, the derived Phase 1 standings, and how far the group phase has
 * progressed. The standings are derived from raw rows, never read from storage.
 */
export async function fetchGroupPhaseState(): Promise<GroupPhaseState> {
  const teams = await fetchTeamOptions()

  const [levelsResult, membersResult, phase1Phase, groupPhase] = await Promise.all([
    supabase.from('teams').select('id').not('level', 'is', null).limit(1),
    supabase.from('group_members').select('group_id').limit(1),
    supabase.from('phases').select('id').eq('key', 'phase_1').maybeSingle(),
    supabase.from('phases').select('id').eq('key', 'group').maybeSingle(),
  ])

  throwIfError(levelsResult.error)
  throwIfError(membersResult.error)
  throwIfError(phase1Phase.error)
  throwIfError(groupPhase.error)

  const phase1Teams: TeamInput[] = teams.map((team) => ({
    id: team.id,
    name: team.name,
  }))

  const matches = phase1Phase.data?.id
    ? await fetchPhase1MatchInputs(phase1Phase.data.id as string)
    : []

  const standings = computePhaseStandings({ teams: phase1Teams, matches })

  let matchesCreated = false
  if (groupPhase.data?.id) {
    const { data, error } = await supabase
      .from('matches')
      .select('id')
      .eq('phase_id', groupPhase.data.id)
      .eq('match_type', 'normal')
      .limit(1)

    throwIfError(error)
    matchesCreated = (data ?? []).length > 0
  }

  return {
    teams,
    phase1Locked: (levelsResult.data ?? []).length > 0,
    standings,
    drawLocked: (membersResult.data ?? []).length > 0,
    matchesCreated,
    groupPhaseId: (groupPhase.data?.id as string | undefined) ?? null,
  }
}

async function fetchPhase1MatchInputs(
  phaseId: string,
): Promise<StandingMatchInput[]> {
  const { data, error } = await supabase
    .from('matches')
    .select(
      'id, team_a_id, team_b_id, status, match_type, special_outcome, special_outcome_team_id, awarded_points_a, awarded_points_b, round_format',
    )
    .eq('phase_id', phaseId)

  throwIfError(error)
  if (!data || data.length === 0) return []

  const matchIds = data.map((match) => match.id as string)

  const [roundsResult, miniGameResult, warningsResult] = await Promise.all([
    supabase
      .from('match_rounds')
      .select('match_id, round_number, outcome, is_sudden_death')
      .in('match_id', matchIds),
    supabase
      .from('mini_game_scores')
      .select('match_id, team_id, points')
      .in('match_id', matchIds),
    supabase.from('warnings').select('match_id, team_id').in('match_id', matchIds),
  ])

  throwIfError(roundsResult.error)
  throwIfError(miniGameResult.error)
  throwIfError(warningsResult.error)

  const roundsByMatch = new Map<string, NonNullable<StandingMatchInput['rounds']>>()
  for (const round of roundsResult.data ?? []) {
    const list = roundsByMatch.get(round.match_id as string) ?? []
    list.push({
      roundNumber: round.round_number as number,
      outcome: round.outcome as 'win_a' | 'win_b' | 'draw',
      isSuddenDeath: round.is_sudden_death as boolean,
    })
    roundsByMatch.set(round.match_id as string, list)
  }

  const miniGameByMatch = new Map<
    string,
    NonNullable<StandingMatchInput['miniGameScores']>
  >()
  for (const score of miniGameResult.data ?? []) {
    const list = miniGameByMatch.get(score.match_id as string) ?? []
    list.push({
      teamId: score.team_id as string,
      points: score.points as number,
    })
    miniGameByMatch.set(score.match_id as string, list)
  }

  const warningsByMatch = new Map<
    string,
    NonNullable<StandingMatchInput['warnings']>
  >()
  for (const warning of warningsResult.data ?? []) {
    const list = warningsByMatch.get(warning.match_id as string) ?? []
    list.push({ teamId: warning.team_id as string })
    warningsByMatch.set(warning.match_id as string, list)
  }

  return data.map((match) => ({
    id: match.id as string,
    teamAId: match.team_a_id as string,
    teamBId: match.team_b_id as string,
    status: match.status as StandingMatchInput['status'],
    matchType: match.match_type as StandingMatchInput['matchType'],
    roundFormat: match.round_format as 3 | 5,
    specialOutcome:
      (match.special_outcome as StandingMatchInput['specialOutcome']) ?? null,
    specialOutcomeTeamId: (match.special_outcome_team_id as string | null) ?? null,
    awardedPointsA: (match.awarded_points_a as number | null) ?? null,
    awardedPointsB: (match.awarded_points_b as number | null) ?? null,
    rounds: roundsByMatch.get(match.id as string) ?? [],
    miniGameScores: miniGameByMatch.get(match.id as string) ?? [],
    warnings: warningsByMatch.get(match.id as string) ?? [],
  }))
}

export async function fetchGroupMatches(phaseId: string): Promise<GroupMatch[]> {
  const [matchesResult, groupsResult] = await Promise.all([
    supabase
      .from('matches')
      .select(
        'id, group_id, team_a_id, team_b_id, arena_id, match_order, status',
      )
      .eq('phase_id', phaseId)
      .eq('match_type', 'normal')
      .order('match_order')
      .order('created_at'),
    supabase.from('groups').select('id, label').eq('phase_id', phaseId),
  ])

  throwIfError(matchesResult.error)
  throwIfError(groupsResult.error)

  const labels = new Map(
    (groupsResult.data ?? []).map((group) => [group.id as string, group.label as string]),
  )

  return (matchesResult.data ?? []).map((match) => ({
    id: match.id as string,
    groupId: (match.group_id as string | null) ?? null,
    groupLabel: match.group_id ? labels.get(match.group_id as string) ?? null : null,
    teamAId: match.team_a_id as string,
    teamBId: match.team_b_id as string,
    arenaId: (match.arena_id as string | null) ?? null,
    matchOrder: match.match_order as number,
    status: match.status as string,
  }))
}

export async function updateGroupMatchSchedule(
  matchId: string,
  arenaId: string | null,
  matchOrder: number,
): Promise<void> {
  const { error } = await supabase
    .from('matches')
    .update({ arena_id: arenaId, match_order: matchOrder })
    .eq('id', matchId)

  throwIfError(error)
}

function mapRpcError(message: string): AdminApiError {
  const token = message.split('\n')[0].trim()

  const known: Record<string, string> = {
    ADMIN_ONLY: 'Only an admin can do that.',
    PHASE1_NOT_FOUND: 'Phase 1 is missing. Apply the reference-data migration.',
    PHASE1_CUTOFF_TIED:
      'An unresolved tie touches the top-15 cutoff. Resolve it with a playoff before locking.',
    STANDINGS_INVALID:
      'The standings could not be validated. Reload the page and finish all Phase 1 matches first.',
    GROUP_DRAW_EXISTS:
      'The group draw already exists. Clear it before re-locking Phase 1.',
    GROUP_MATCHES_EXIST: 'Group matches already exist.',
    GROUP_RESULTS_EXIST: 'Cannot clear the draw after results are recorded.',
  }

  if (known[token]) return new AdminApiError(token, known[token])

  console.error('Unmapped RPC error:', message)
  return new AdminApiError('DB_ERROR', message || 'The change could not be saved. Try again.')
}
