import { supabase } from './supabase'
import { fetchTeamOptions, type TeamOption } from './teams'
import { fetchArenas, type Arena } from './dohyos'
import { fetchRecentAudit, type AuditEntry } from './auditLog'
import {
  computePhaseStandings,
  type PhaseStandings,
  type StandingMatchInput,
  type TeamInput,
  type UnresolvedTie,
} from '../lib/standings'

export type { UnresolvedTie }

/** A match row used by the dashboard for all phases. */
export type DashboardMatch = {
  id: string
  phaseId: string
  phaseKey: 'phase_1' | 'group' | 'knockout'
  stage: string
  groupLabel: string | null
  teamAId: string
  teamBId: string
  arenaId: string | null
  matchOrder: number
  status: string
  matchType: 'normal' | 'playoff'
  roundFormat: 3 | 5
  bracketMatchKey: string | null
}

/** Complete dashboard state loaded in one query batch. */
export type DashboardState = {
  phases: DashboardPhase[]
  matches: DashboardMatch[]
  arenas: Arena[]
  teams: TeamOption[]
  standings: Record<'phase_1' | 'group' | 'knockout', PhaseStandings>
  unresolvedTies: UnresolvedTie[]
  auditLog: AuditEntry[]
}

export type DashboardPhase = {
  id: string
  key: 'phase_1' | 'group' | 'knockout'
  name: string
  sortOrder: number
}

/** Dohyo live view: current and next match per arena. */
export type DohyoLiveView = {
  arena: Arena
  currentMatch: DashboardMatch | null
  nextMatch: DashboardMatch | null
}

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

async function fetchPhases(): Promise<DashboardPhase[]> {
  const { data, error } = await supabase
    .from('phases')
    .select('id, key, name, sort_order')
    .order('sort_order')

  throwIfError(error)

  return (data ?? []).map((row) => ({
    id: row.id as string,
    key: row.key as 'phase_1' | 'group' | 'knockout',
    name: row.name as string,
    sortOrder: row.sort_order as number,
  }))
}

async function fetchAllMatches(): Promise<DashboardMatch[]> {
  const { data, error } = await supabase
    .from('matches')
    .select(
      'id, phase_id, stage, group_id, arena_id, team_a_id, team_b_id, match_order, status, match_type, round_format, bracket_match_key',
    )
    .order('phase_id')
    .order('match_order')
    .order('created_at')

  throwIfError(error)

  if (!data || data.length === 0) return []

  const [groupsResult, phasesResult] = await Promise.all([
    supabase
      .from('groups')
      .select('id, label')
      .in('id', [...new Set(data.map((m) => m.group_id).filter(Boolean) as string[])]),
    supabase.from('phases').select('id, key').in('id', [...new Set(data.map((m) => m.phase_id) as string[])]),
  ])

  throwIfError(groupsResult.error)
  throwIfError(phasesResult.error)

  const groupLabels = new Map(
    (groupsResult.data ?? []).map((g) => [g.id as string, g.label as string]),
  )
  const phaseKeys = new Map(
    (phasesResult.data ?? []).map((p) => [p.id as string, p.key as string]),
  )

  return data.map((match) => ({
    id: match.id as string,
    phaseId: match.phase_id as string,
    phaseKey: (phaseKeys.get(match.phase_id as string) ?? 'phase_1') as 'phase_1' | 'group' | 'knockout',
    stage: match.stage as string,
    groupLabel: match.group_id ? groupLabels.get(match.group_id as string) ?? null : null,
    teamAId: match.team_a_id as string,
    teamBId: match.team_b_id as string,
    arenaId: (match.arena_id as string | null) ?? null,
    matchOrder: match.match_order as number,
    status: match.status as string,
    matchType: match.match_type as 'normal' | 'playoff',
    roundFormat: match.round_format as 3 | 5,
    bracketMatchKey: (match.bracket_match_key as string | null) ?? null,
  }))
}

async function fetchStandingsForPhase(
  phaseKey: 'phase_1' | 'group' | 'knockout',
  teams: TeamOption[],
  matches: DashboardMatch[],
): Promise<PhaseStandings> {
  const phaseMatches = matches.filter((m) => m.phaseKey === phaseKey)
  const teamInputs: TeamInput[] = teams.map((team) => ({ id: team.id, name: team.name }))

  const matchIds = phaseMatches.map((m) => m.id)
  if (matchIds.length === 0) {
    return computePhaseStandings({ teams: teamInputs, matches: [] })
  }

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

  const roundsByMatch = new Map<string, StandingMatchInput['rounds']>()
  for (const round of roundsResult.data ?? []) {
    const list = roundsByMatch.get(round.match_id as string) ?? []
    list.push({
      roundNumber: round.round_number as number,
      outcome: round.outcome as 'win_a' | 'win_b' | 'draw',
      isSuddenDeath: round.is_sudden_death as boolean,
    })
    roundsByMatch.set(round.match_id as string, list)
  }

  const miniGameByMatch = new Map<string, StandingMatchInput['miniGameScores']>()
  for (const score of miniGameResult.data ?? []) {
    const list = miniGameByMatch.get(score.match_id as string) ?? []
    list.push({
      teamId: score.team_id as string,
      points: score.points as number,
    })
    miniGameByMatch.set(score.match_id as string, list)
  }

  const warningsByMatch = new Map<string, StandingMatchInput['warnings']>()
  for (const warning of warningsResult.data ?? []) {
    const list = warningsByMatch.get(warning.match_id as string) ?? []
    list.push({ teamId: warning.team_id as string })
    warningsByMatch.set(warning.match_id as string, list)
  }

  const standingMatches: StandingMatchInput[] = phaseMatches.map((match) => ({
    id: match.id,
    teamAId: match.teamAId,
    teamBId: match.teamBId,
    status: match.status as StandingMatchInput['status'],
    matchType: match.matchType,
    roundFormat: match.roundFormat,
    specialOutcome: null, // Not fetched here; would need matches table join
    rounds: roundsByMatch.get(match.id) ?? [],
    miniGameScores: miniGameByMatch.get(match.id) ?? [],
    warnings: warningsByMatch.get(match.id) ?? [],
  }))

  // Fetch special outcomes separately from matches table
  const { data: matchDetails, error: matchDetailsError } = await supabase
    .from('matches')
    .select(
      'id, special_outcome, special_outcome_team_id, awarded_points_a, awarded_points_b',
    )
    .in('id', matchIds)

  throwIfError(matchDetailsError)

  const specialOutcomeMap = new Map(
    (matchDetails ?? []).map((m) => [
      m.id as string,
      {
        specialOutcome: (m.special_outcome as StandingMatchInput['specialOutcome']) ?? null,
        specialOutcomeTeamId: (m.special_outcome_team_id as string | null) ?? null,
        awardedPointsA: (m.awarded_points_a as number | null) ?? null,
        awardedPointsB: (m.awarded_points_b as number | null) ?? null,
      },
    ]),
  )

  for (const standingMatch of standingMatches) {
    const detail = specialOutcomeMap.get(standingMatch.id)
    if (detail) {
      standingMatch.specialOutcome = detail.specialOutcome
      standingMatch.specialOutcomeTeamId = detail.specialOutcomeTeamId
      standingMatch.awardedPointsA = detail.awardedPointsA
      standingMatch.awardedPointsB = detail.awardedPointsB
    }
  }

  return computePhaseStandings({ teams: teamInputs, matches: standingMatches })
}

/**
 * Loads everything the admin dashboard needs in parallel.
 * This is the single entry point for the dashboard page.
 */
export async function fetchDashboardState(): Promise<DashboardState> {
  const [phases, teams, arenas, matches, auditLog] = await Promise.all([
    fetchPhases(),
    fetchTeamOptions(),
    fetchArenas(),
    fetchAllMatches(),
    fetchRecentAudit(50),
  ])

  const standings = await Promise.all([
    fetchStandingsForPhase('phase_1', teams, matches),
    fetchStandingsForPhase('group', teams, matches),
    fetchStandingsForPhase('knockout', teams, matches),
  ])

  const standingsMap: Record<'phase_1' | 'group' | 'knockout', PhaseStandings> = {
    phase_1: standings[0],
    group: standings[1],
    knockout: standings[2],
  }

  // Collect all unresolved ties from all phases
  const unresolvedTies = [
    ...standingsMap.phase_1.unresolvedTies,
    ...standingsMap.group.unresolvedTies,
    ...standingsMap.knockout.unresolvedTies,
  ]

  return {
    phases,
    matches,
    arenas,
    teams,
    standings: standingsMap,
    unresolvedTies,
    auditLog,
  }
}

/** Builds the live dohyo view from current matches. */
export function buildDohyoLiveView(
  arenas: Arena[],
  matches: DashboardMatch[],
): DohyoLiveView[] {
  const matchesByArena = new Map<string, DashboardMatch[]>()
  for (const match of matches) {
    if (!match.arenaId) continue
    const list = matchesByArena.get(match.arenaId) ?? []
    list.push(match)
    matchesByArena.set(match.arenaId, list)
  }

  return arenas.map((arena) => {
    const arenaMatches = matchesByArena.get(arena.id) ?? []
    const scheduled = arenaMatches.filter((m) =>
      ['scheduled', 'called', 'in_progress'].includes(m.status),
    )

    // Sort by match_order
    scheduled.sort((a, b) => a.matchOrder - b.matchOrder)

    const finished = arenaMatches.filter((m) => m.status === 'finished')

    // Current = last finished or first in-progress/called
    let currentMatch: DashboardMatch | null = null
    const inProgressOrCalled = arenaMatches.find(
      (m) => m.status === 'in_progress' || m.status === 'called',
    )
    if (inProgressOrCalled) {
      currentMatch = inProgressOrCalled
    } else if (finished.length > 0) {
      currentMatch = finished[finished.length - 1]
    } else if (scheduled.length > 0) {
      currentMatch = scheduled[0]
    }

    // Next = first scheduled after current
    let nextMatch: DashboardMatch | null = null
    if (currentMatch) {
      const remaining = scheduled.filter((m) => m.matchOrder > currentMatch.matchOrder)
      if (remaining.length > 0) nextMatch = remaining[0]
    } else if (scheduled.length > 0) {
      nextMatch = scheduled[0]
    }

    return { arena, currentMatch, nextMatch }
  })
}

/** Filter options for the matches table. */
export type MatchesFilter = {
  status: string | 'all'
  arenaId: string | 'all'
  phaseKey: 'phase_1' | 'group' | 'knockout' | 'all'
  search: string
}

/** Applies filters to a match list. */
export function filterMatches(
  matches: DashboardMatch[],
  teams: TeamOption[],
  filter: MatchesFilter,
): DashboardMatch[] {
  let result = [...matches]

  if (filter.status !== 'all') {
    result = result.filter((m) => m.status === filter.status)
  }

  if (filter.arenaId !== 'all') {
    result = result.filter((m) => m.arenaId === filter.arenaId)
  }

  if (filter.phaseKey !== 'all') {
    result = result.filter((m) => m.phaseKey === filter.phaseKey)
  }

  if (filter.search.trim()) {
    const term = filter.search.trim().toLowerCase()
    const teamNames = new Map(teams.map((t) => [t.id, t.name.toLowerCase()]))
    result = result.filter(
      (m) =>
        teamNames.get(m.teamAId)?.includes(term) ||
        teamNames.get(m.teamBId)?.includes(term) ||
        m.stage.toLowerCase().includes(term) ||
        m.groupLabel?.toLowerCase().includes(term) ||
        m.bracketMatchKey?.toLowerCase().includes(term),
    )
  }

  return result.sort((a, b) => {
    if (a.phaseKey !== b.phaseKey) {
      const phaseOrder: Record<string, number> = { phase_1: 0, group: 1, knockout: 2 }
      return phaseOrder[a.phaseKey] - phaseOrder[b.phaseKey]
    }
    if (a.matchOrder !== b.matchOrder) return a.matchOrder - b.matchOrder
    return a.id.localeCompare(b.id)
  })
}