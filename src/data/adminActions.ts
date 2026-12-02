import { AdminApiError } from './adminApi'
import { supabase } from './supabase'

export type MatchUpdatePayload = {
  arenaId: string | null
  status: string
  teamAId: string
  teamBId: string
  matchOrder: number
}

export type RoundInput = {
  roundNumber: number
  outcome: 'win_a' | 'win_b' | 'draw'
  isSuddenDeath?: boolean
  reason?: string | null
}

export type MiniGameScoreInput = {
  teamId: string
  points: number
}

export type WarningInput = {
  teamId: string
  reason: string
  note?: string | null
  roundId?: string | null
}

export type SpecialOutcomeInput = {
  type: 'no_show' | 'both_lose' | 'disqualification'
  teamId?: string | null
  awardedPointsA?: number | null
  awardedPointsB?: number | null
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

function mapRpcError(message: string): AdminApiError {
  const token = message.split('\n')[0].trim()

  const known: Record<string, string> = {
    ADMIN_ONLY: 'Only an admin can do that.',
    MATCH_NOT_FOUND: 'Match not found.',
    MATCH_HAS_RESULTS: 'Cannot change teams on a match with existing results.',
    ARENA_CONFLICT: 'That arena already has a match at this slot.',
    INVALID_STATUS_TRANSITION: 'Invalid status change.',
    MATCH_UNDECIDED: 'A knockout or playoff match cannot finish without a winner.',
    BOTH_LOSE_INVALID: 'Both-lose is not allowed in a knockout match.',
  }

  if (known[token]) return new AdminApiError(token, known[token])

  console.error('Unmapped RPC error:', message)
  return new AdminApiError('DB_ERROR', message || 'The change could not be saved. Try again.')
}

/**
 * Updates a match's basic fields (arena, status, teams, order).
 * Every change is audited by database triggers.
 */
export async function updateMatchBasics(
  matchId: string,
  payload: MatchUpdatePayload,
): Promise<void> {
  const { error } = await supabase
    .from('matches')
    .update({
      arena_id: payload.arenaId,
      status: payload.status,
      team_a_id: payload.teamAId,
      team_b_id: payload.teamBId,
      match_order: payload.matchOrder,
    })
    .eq('id', matchId)

  throwIfError(error)
}

/**
 * Upserts a single round outcome. Uses the match_rounds unique constraint
 * on (match_id, round_number) to replace or insert.
 */
export async function upsertRound(
  matchId: string,
  round: RoundInput,
): Promise<void> {
  const { error } = await supabase.from('match_rounds').upsert(
    {
      match_id: matchId,
      round_number: round.roundNumber,
      outcome: round.outcome,
      is_sudden_death: round.isSuddenDeath ?? false,
      reason: round.reason ?? null,
    },
    { onConflict: 'match_id,round_number' },
  )

  throwIfError(error)
}

/**
 * Deletes a round by match and round number.
 */
export async function deleteRound(matchId: string, roundNumber: number): Promise<void> {
  const { error } = await supabase
    .from('match_rounds')
    .delete()
    .eq('match_id', matchId)
    .eq('round_number', roundNumber)

  throwIfError(error)
}

/**
 * Upserts a mini-game score for one team in one match.
 */
export async function upsertMiniGameScore(
  matchId: string,
  score: MiniGameScoreInput,
): Promise<void> {
  const { error } = await supabase.from('mini_game_scores').upsert(
    {
      match_id: matchId,
      team_id: score.teamId,
      points: score.points,
    },
    { onConflict: 'match_id,team_id' },
  )

  throwIfError(error)
}

/**
 * Deletes a mini-game score.
 */
export async function deleteMiniGameScore(matchId: string, teamId: string): Promise<void> {
  const { error } = await supabase
    .from('mini_game_scores')
    .delete()
    .eq('match_id', matchId)
    .eq('team_id', teamId)

  throwIfError(error)
}

/**
 * Inserts a warning. Multiple warnings per team per match are allowed.
 */
export async function insertWarning(
  matchId: string,
  warning: WarningInput,
): Promise<void> {
  const { error } = await supabase.from('warnings').insert({
    match_id: matchId,
    team_id: warning.teamId,
    reason: warning.reason,
    note: warning.note ?? null,
    round_id: warning.roundId ?? null,
  })

  throwIfError(error)
}

/**
 * Deletes a specific warning by ID.
 */
export async function deleteWarning(warningId: string): Promise<void> {
  const { error } = await supabase.from('warnings').delete().eq('id', warningId)
  throwIfError(error)
}

/**
 * Sets a special outcome on a match. Every field is audited by triggers.
 */
export async function setSpecialOutcome(
  matchId: string,
  input: SpecialOutcomeInput,
): Promise<void> {
  const { error } = await supabase.from('matches').update({
    special_outcome: input.type,
    special_outcome_team_id: input.type === 'no_show' || input.type === 'disqualification' ? input.teamId : null,
    awarded_points_a: input.type === 'disqualification' ? input.awardedPointsA : null,
    awarded_points_b: input.type === 'disqualification' ? input.awardedPointsB : null,
  }).eq('id', matchId)

  throwIfError(error)
}

/**
 * Clears the special outcome on a match.
 */
export async function clearSpecialOutcome(matchId: string): Promise<void> {
  const { error } = await supabase.from('matches').update({
    special_outcome: null,
    special_outcome_team_id: null,
    awarded_points_a: null,
    awarded_points_b: null,
  }).eq('id', matchId)

  throwIfError(error)
}

/**
 * Creates a playoff match for an unresolved tie.
 * The admin provides the two teams; the match is created in the same phase
 * as the tied teams' phase (normally 'group').
 */
export async function createPlayoffMatch(
  phaseId: string,
  teamAId: string,
  teamBId: string,
  stage: string = 'Playoff',
): Promise<string> {
  const { data, error } = await supabase
    .from('matches')
    .insert({
      phase_id: phaseId,
      stage,
      team_a_id: teamAId,
      team_b_id: teamBId,
      match_type: 'playoff',
      round_format: 3,
      status: 'scheduled',
      match_order: 0,
    })
    .select('id')
    .single()

  throwIfError(error)
  if (!data) throw new Error('Failed to create playoff match')
  return data.id as string
}

/**
 * Fetches all rounds for a match with details.
 */
export async function fetchMatchRounds(matchId: string) {
  const { data, error } = await supabase
    .from('match_rounds')
    .select('id, round_number, outcome, is_sudden_death, reason, created_at')
    .eq('match_id', matchId)
    .order('round_number')

  throwIfError(error)
  return data ?? []
}

/**
 * Fetches all mini-game scores for a match.
 */
export async function fetchMatchMiniGameScores(matchId: string) {
  const { data, error } = await supabase
    .from('mini_game_scores')
    .select('id, team_id, points, created_at')
    .eq('match_id', matchId)

  throwIfError(error)
  return data ?? []
}

/**
 * Fetches all warnings for a match.
 */
export async function fetchMatchWarnings(matchId: string) {
  const { data, error } = await supabase
    .from('warnings')
    .select('id, round_id, team_id, reason, note, created_at')
    .eq('match_id', matchId)

  throwIfError(error)
  return data ?? []
}

/**
 * Fetches a match with all its result data for the edit dialog.
 */
export async function fetchMatchWithResults(matchId: string) {
  const [matchResult, rounds, miniGameScores, warnings] = await Promise.all([
    supabase.from('matches').select('*').eq('id', matchId).maybeSingle(),
    fetchMatchRounds(matchId),
    fetchMatchMiniGameScores(matchId),
    fetchMatchWarnings(matchId),
  ])

  throwIfError(matchResult.error)

  return {
    match: matchResult.data,
    rounds,
    miniGameScores,
    warnings,
  }
}

/**
 * Phase control RPCs
 */
export async function lockPhase1(standingsJson: unknown): Promise<{ locked: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_lock_phase1_with_standings', {
    p_standings: standingsJson,
  })

  if (error) throw mapRpcError(error.message)
  return data as { locked: boolean; message: string }
}

export async function previewGroupDraw(): Promise<{ groups: unknown; message: string }> {
  const { data, error } = await supabase.rpc('admin_preview_group_draw')
  if (error) throw mapRpcError(error.message)
  return data as { groups: unknown; message: string }
}

export async function lockGroupDraw(groups: unknown): Promise<{ locked: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_lock_group_draw', { p_groups: groups })
  if (error) throw mapRpcError(error.message)
  return data as { locked: boolean; message: string }
}

export async function createGroupMatches(): Promise<{ matches_created: number; message: string }> {
  const { data, error } = await supabase.rpc('admin_create_group_matches')
  if (error) throw mapRpcError(error.message)
  return data as { matches_created: number; message: string }
}

export async function clearGroupDraw(): Promise<{ cleared: boolean; message: string }> {
  const { data, error } = await supabase.rpc('admin_clear_group_draw')
  if (error) throw mapRpcError(error.message)
  return data as { cleared: boolean; message: string }
}

export async function createKnockoutBracket(): Promise<{ bracket_id: string; message: string }> {
  const { data, error } = await supabase.rpc('admin_create_knockout_bracket')
  if (error) throw mapRpcError(error.message)
  return data as { bracket_id: string; message: string }
}

export async function lockKnockoutBracket(): Promise<{ locked: boolean; matches_created: number; message: string }> {
  const { data, error } = await supabase.rpc('admin_lock_knockout_bracket')
  if (error) throw mapRpcError(error.message)
  return data as { locked: boolean; matches_created: number; message: string }
}

/**
 * Helper to get phase ID by key
 */
export async function getPhaseId(key: 'phase_1' | 'group' | 'knockout'): Promise<string | null> {
  const { data, error } = await supabase.from('phases').select('id').eq('key', key).maybeSingle()
  throwIfError(error)
  return (data?.id as string) ?? null
}