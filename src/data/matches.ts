import type { MatchStatus } from '../types'
import { supabase } from './supabase'

/**
 * Match data access.
 *
 * Phase 1 pairings are entered by an admin, manually or from CSV. The app never
 * generates pairings. Winners and standings are computed elsewhere from raw
 * results; no totals are stored here.
 */
export const PHASE1_STAGE = 'Phase 1'

export type Phase1Match = {
  id: string
  teamAId: string
  teamBId: string
  arenaId: string | null
  matchOrder: number
  status: MatchStatus
  stage: string
}

export type MatchDraft = {
  teamAId: string
  teamBId: string
  arenaId: string | null
  matchOrder: number
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

export async function fetchPhase1Phase(): Promise<{ id: string }> {
  const { data, error } = await supabase
    .from('phases')
    .select('id')
    .eq('key', 'phase_1')
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) {
    throw new Error(
      'Phase 1 is missing. Apply the reference-data migration before creating matches.',
    )
  }

  return { id: data.id as string }
}

export async function fetchPhase1Matches(phaseId: string): Promise<Phase1Match[]> {
  const { data, error } = await supabase
    .from('matches')
    .select(
      'id, team_a_id, team_b_id, arena_id, match_order, status, stage',
    )
    .eq('phase_id', phaseId)
    .order('match_order')
    .order('created_at')

  throwIfError(error)

  return (data ?? []).map((row) => ({
    id: row.id as string,
    teamAId: row.team_a_id as string,
    teamBId: row.team_b_id as string,
    arenaId: (row.arena_id as string | null) ?? null,
    matchOrder: row.match_order as number,
    status: row.status as MatchStatus,
    stage: row.stage as string,
  }))
}

function payload(phaseId: string, draft: MatchDraft) {
  return {
    phase_id: phaseId,
    stage: PHASE1_STAGE,
    team_a_id: draft.teamAId,
    team_b_id: draft.teamBId,
    arena_id: draft.arenaId,
    match_order: draft.matchOrder,
    match_type: 'normal',
    round_format: 3,
    status: 'scheduled',
  }
}

export async function createPhase1Match(
  phaseId: string,
  draft: MatchDraft,
): Promise<string> {
  const { data, error } = await supabase
    .from('matches')
    .insert(payload(phaseId, draft))
    .select('id')
    .single()

  if (error) throw new Error(error.message)
  return data.id as string
}

export async function updatePhase1Match(
  matchId: string,
  draft: MatchDraft,
): Promise<void> {
  const { error } = await supabase
    .from('matches')
    .update({
      team_a_id: draft.teamAId,
      team_b_id: draft.teamBId,
      arena_id: draft.arenaId,
      match_order: draft.matchOrder,
    })
    .eq('id', matchId)

  throwIfError(error)
}

export async function deletePhase1Match(matchId: string): Promise<void> {
  const { error } = await supabase.from('matches').delete().eq('id', matchId)
  throwIfError(error)
}

export async function importPhase1Matches(
  phaseId: string,
  drafts: MatchDraft[],
): Promise<number> {
  if (drafts.length === 0) return 0

  const { data, error } = await supabase
    .from('matches')
    .insert(drafts.map((draft) => payload(phaseId, draft)))
    .select('id')

  if (error) throw new Error(error.message)
  return (data ?? []).length
}
