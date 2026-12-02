import { AdminApiError } from './adminApi'
import { supabase } from './supabase'
import { fetchTeamOptions, type TeamOption } from './teams'
import {
  KNOCKOUT_MATCH_IDS,
  QUARTER_FINAL_SLOTS,
  createEmptyKnockoutBracket,
  resolveKnockoutBracket,
  type KnockoutBracket,
  type KnockoutMatchId,
  type KnockoutMatchInput,
  type KnockoutMatchStatus,
  type QuarterFinalSlot,
  type ResolvedKnockoutBracket,
} from '../lib/knockout'

export type KnockoutState = {
  phaseId: string
  bracketId: string | null
  locked: boolean
  lockedAt: string | null
  slots: Record<QuarterFinalSlot, string | null>
  teams: TeamOption[]
  bracket: KnockoutBracket
  resolved: ResolvedKnockoutBracket
}

export type KnockoutAuditRow = {
  id: number
  actorLabel: string
  action: string
  slot: string | null
  fromTeamId: string | null
  toTeamId: string | null
  createdAt: string
}

export type CreateBracketResult = {
  bracket_id: string
  locked: boolean
  message: string
}

export type SetSlotResult = {
  slot: QuarterFinalSlot
  team_id: string | null
  message: string
}

export type LockBracketResult = {
  locked: boolean
  matches_created: number
  message: string
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

function isMatchId(value: string): value is KnockoutMatchId {
  return (KNOCKOUT_MATCH_IDS as readonly string[]).includes(value)
}

function emptySlots(): Record<QuarterFinalSlot, string | null> {
  return Object.fromEntries(
    QUARTER_FINAL_SLOTS.map((slot) => [slot, null]),
  ) as Record<QuarterFinalSlot, string | null>
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : null
}

/**
 * Everything the knockout page needs in one load: the phase, the bracket and
 * its slots, the teams, the raw match results, and the resolved bracket.
 *
 * The resolved bracket is derived in the pure library, never stored.
 */
export async function fetchKnockoutState(): Promise<KnockoutState> {
  const [teams, phaseResult] = await Promise.all([
    fetchTeamOptions(),
    supabase.from('phases').select('id').eq('key', 'knockout').maybeSingle(),
  ])

  throwIfError(phaseResult.error)

  if (!phaseResult.data?.id) {
    throw new Error(
      'The knockout phase is missing. Apply the reference-data migration.',
    )
  }

  const phaseId = phaseResult.data.id as string

  const bracketResult = await supabase
    .from('knockout_brackets')
    .select('id, locked, locked_at')
    .eq('phase_id', phaseId)
    .maybeSingle()

  throwIfError(bracketResult.error)

  const bracketId = (bracketResult.data?.id as string | undefined) ?? null
  const locked = Boolean(bracketResult.data?.locked)
  const lockedAt =
    (bracketResult.data?.locked_at as string | null | undefined) ?? null

  const slots = emptySlots()
  const matches: Partial<Record<KnockoutMatchId, KnockoutMatchInput>> = {}

  if (bracketId) {
    const [slotsResult, matchesResult] = await Promise.all([
      supabase
        .from('knockout_slots')
        .select('slot, team_id')
        .eq('bracket_id', bracketId),
      supabase
        .from('matches')
        .select(
          'id, team_a_id, team_b_id, status, bracket_match_key',
        )
        .eq('phase_id', phaseId)
        .not('bracket_match_key', 'is', null),
    ])

    throwIfError(slotsResult.error)
    throwIfError(matchesResult.error)

    for (const row of slotsResult.data ?? []) {
      const slot = row.slot as string
      if ((QUARTER_FINAL_SLOTS as readonly string[]).includes(slot)) {
        slots[slot as QuarterFinalSlot] =
          (row.team_id as string | null | undefined) ?? null
      }
    }

    const matchRows = matchesResult.data ?? []
    const matchIds = matchRows.map((row) => row.id as string)

    const roundsByMatch = new Map<
      string,
      NonNullable<KnockoutMatchInput['rounds']>
    >()
    const miniGameByMatch = new Map<
      string,
      NonNullable<KnockoutMatchInput['miniGameScores']>
    >()

    if (matchIds.length > 0) {
      const [roundsResult, miniGameResult] = await Promise.all([
        supabase
          .from('match_rounds')
          .select('match_id, round_number, outcome, is_sudden_death')
          .in('match_id', matchIds),
        supabase
          .from('mini_game_scores')
          .select('match_id, team_id, points')
          .in('match_id', matchIds),
      ])

      throwIfError(roundsResult.error)
      throwIfError(miniGameResult.error)

      for (const round of roundsResult.data ?? []) {
        const list = roundsByMatch.get(round.match_id as string) ?? []
        list.push({
          roundNumber: round.round_number as number,
          outcome: round.outcome as 'win_a' | 'win_b' | 'draw',
          isSuddenDeath: round.is_sudden_death as boolean,
        })
        roundsByMatch.set(round.match_id as string, list)
      }

      for (const score of miniGameResult.data ?? []) {
        const list = miniGameByMatch.get(score.match_id as string) ?? []
        list.push({
          teamId: score.team_id as string,
          points: score.points as number,
        })
        miniGameByMatch.set(score.match_id as string, list)
      }
    }

    for (const row of matchRows) {
      const key = row.bracket_match_key as string | null
      if (!key || !isMatchId(key)) continue

      matches[key] = {
        id: key,
        teamAId: row.team_a_id as string,
        teamBId: row.team_b_id as string,
        status: row.status as KnockoutMatchStatus,
        rounds: roundsByMatch.get(row.id as string) ?? [],
        miniGameScores: miniGameByMatch.get(row.id as string) ?? [],
      }
    }
  }

  const bracket: KnockoutBracket = {
    ...createEmptyKnockoutBracket(),
    locked,
    lockedAt,
    slots,
    matches,
  }

  return {
    phaseId,
    bracketId,
    locked,
    lockedAt,
    slots,
    teams,
    bracket,
    resolved: resolveKnockoutBracket(bracket),
  }
}

/** Recent slot/lock audit rows for the admin page. */
export async function fetchKnockoutAudit(
  limit = 12,
): Promise<KnockoutAuditRow[]> {
  const { data, error } = await supabase
    .from('audit_log')
    .select('id, actor_label, action, entity_type, old_value, new_value, created_at')
    .in('entity_type', ['knockout_slot', 'knockout_bracket'])
    .order('created_at', { ascending: false })
    .limit(limit)

  throwIfError(error)

  return (data ?? []).map((row) => {
    const next = asRecord(row.new_value)
    const previous = asRecord(row.old_value)

    return {
      id: row.id as number,
      actorLabel: row.actor_label as string,
      action: row.action as string,
      slot: (next?.slot as string | undefined) ?? null,
      fromTeamId: (previous?.team_id as string | null | undefined) ?? null,
      toTeamId: (next?.team_id as string | null | undefined) ?? null,
      createdAt: row.created_at as string,
    }
  })
}

export async function createKnockoutBracket(): Promise<CreateBracketResult> {
  const { data, error } = await supabase.rpc('admin_create_knockout_bracket')

  if (error) throw mapRpcError(error.message)
  return data as CreateBracketResult
}

export async function setKnockoutSlot(
  slot: QuarterFinalSlot,
  teamId: string | null,
): Promise<SetSlotResult> {
  const { data, error } = await supabase.rpc('admin_set_knockout_slot', {
    p_slot: slot,
    p_team_id: teamId,
  })

  if (error) throw mapRpcError(error.message)
  return data as SetSlotResult
}

export async function lockKnockoutBracket(): Promise<LockBracketResult> {
  const { data, error } = await supabase.rpc('admin_lock_knockout_bracket')

  if (error) throw mapRpcError(error.message)
  return data as LockBracketResult
}

function mapRpcError(message: string): AdminApiError {
  const token = message.split('\n')[0].trim().split(':')[0].trim()

  const known: Record<string, string> = {
    ADMIN_ONLY: 'Only an admin can change the knockout bracket.',
    KNOCKOUT_PHASE_NOT_FOUND:
      'The knockout phase is missing. Apply the reference-data migration.',
    KNOCKOUT_BRACKET_EXISTS: 'The knockout bracket already exists.',
    KNOCKOUT_BRACKET_NOT_FOUND: 'Create the knockout bracket first.',
    KNOCKOUT_SLOT_INVALID: 'That quarter-final slot does not exist.',
    KNOCKOUT_TEAM_UNKNOWN: 'That team no longer exists. Reload the page.',
    KNOCKOUT_TEAM_DUPLICATE:
      'That team already occupies another quarter-final slot.',
    KNOCKOUT_LOCKED:
      'The bracket is locked. Quarter-final slots can no longer change.',
    KNOCKOUT_INCOMPLETE:
      'Place eight distinct teams in the quarter-final slots before locking.',
  }

  if (known[token]) return new AdminApiError(token, known[token])

  console.error('Unmapped knockout RPC error:', message)
  return new AdminApiError(
    'DB_ERROR',
    message || 'The knockout change could not be saved. Try again.',
  )
}
