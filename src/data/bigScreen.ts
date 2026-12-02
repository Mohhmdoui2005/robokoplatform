import { supabase } from './supabase'
import type { MatchStatus } from '../types'
import {
  computePhaseStandings,
  type StandingMatchInput,
  type TeamInput,
} from '../lib/standings'
import {
  resolveKnockoutBracket,
  createEmptyKnockoutBracket,
  QUARTER_FINAL_SLOTS,
  type QuarterFinalSlots,
  type ResolvedKnockoutBracket,
  type KnockoutMatchInput,
  type KnockoutMatchId,
} from '../lib/knockout'

function throwIfError(error: { message: string } | null) {
  if (error) throw new Error(error.message)
}

/** Data needed for the 6 dohyos view. */
export type DohyoMatch = {
  id: string
  arenaNumber: number
  arenaName: string | null
  matchOrder: number
  status: MatchStatus
  teamAId: string
  teamAName: string
  teamBId: string
  teamBName: string
  roundFormat: 3 | 5
  specialOutcome: string | null
  specialOutcomeTeamId: string | null
  rounds: Array<{
    roundNumber: number
    outcome: 'win_a' | 'win_b' | 'draw'
    isSuddenDeath: boolean
  }>
  miniGameScores: Array<{ teamId: string; points: number }>
  /** Derived current round scores */
  currentRoundScores: { teamA: number; teamB: number }
  /** Next match on this dohyo (if any) */
  nextMatch: {
    teamAName: string
    teamBName: string
    matchOrder: number
  } | null
}

export async function fetchDohyosData(): Promise<DohyoMatch[]> {
  const [phasesResult, arenasResult] = await Promise.all([
    supabase.from('phases').select('id, key').in('key', ['phase_1', 'group', 'knockout']),
    supabase.from('arenas').select('id, number, name').order('number'),
  ])

  throwIfError(phasesResult.error)
  throwIfError(arenasResult.error)

  const phaseIds = (phasesResult.data ?? []).map((p) => p.id as string)

  const [matchesResult, teamsResult] = await Promise.all([
    supabase
      .from('matches')
      .select(
        'id, phase_id, arena_id, team_a_id, team_b_id, match_order, status, round_format, special_outcome, special_outcome_team_id, bracket_match_key'
      )
      .in('phase_id', phaseIds)
      .order('match_order')
      .order('created_at'),
    supabase.from('teams').select('id, name'),
  ])

  throwIfError(matchesResult.error)
  throwIfError(teamsResult.error)

  const matchIds = (matchesResult.data ?? []).map((m) => m.id as string)

  const [roundsResult, miniGameResult] = await Promise.all([
    matchIds.length > 0
      ? supabase
          .from('match_rounds')
          .select('match_id, round_number, outcome, is_sudden_death')
          .in('match_id', matchIds)
      : Promise.resolve({ data: [], error: null }),
    matchIds.length > 0
      ? supabase
          .from('mini_game_scores')
          .select('match_id, team_id, points')
          .in('match_id', matchIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  throwIfError(roundsResult.error)
  throwIfError(miniGameResult.error)

  const teamById = new Map((teamsResult.data ?? []).map((t) => [t.id as string, t.name as string]))
  const arenaById = new Map(
    (arenasResult.data ?? []).map((a) => [a.id as string, { number: a.number as number, name: a.name as string }])
  )

  const roundsByMatch = new Map<string, DohyoMatch['rounds']>()
  for (const round of roundsResult.data ?? []) {
    const list = roundsByMatch.get(round.match_id as string) ?? []
    list.push({
      roundNumber: round.round_number as number,
      outcome: round.outcome as 'win_a' | 'win_b' | 'draw',
      isSuddenDeath: round.is_sudden_death as boolean,
    })
    roundsByMatch.set(round.match_id as string, list)
  }

  const miniGameByMatch = new Map<string, DohyoMatch['miniGameScores']>()
  for (const score of miniGameResult.data ?? []) {
    const list = miniGameByMatch.get(score.match_id as string) ?? []
    list.push({ teamId: score.team_id as string, points: score.points as number })
    miniGameByMatch.set(score.match_id as string, list)
  }

  // Group matches by arena
  const matchesByArena = new Map<number, DohyoMatch[]>()
  for (const match of matchesResult.data ?? []) {
    const arena = match.arena_id ? arenaById.get(match.arena_id as string) : null
    const arenaNumber = arena?.number ?? 0
    if (arenaNumber >= 1 && arenaNumber <= 6) {
      const list = matchesByArena.get(arenaNumber) ?? []
      list.push({
        id: match.id as string,
        arenaNumber,
        arenaName: arena?.name ?? null,
        matchOrder: match.match_order as number,
        status: match.status as MatchStatus,
        teamAId: match.team_a_id as string,
        teamAName: teamById.get(match.team_a_id as string) ?? 'TBD',
        teamBId: match.team_b_id as string,
        teamBName: teamById.get(match.team_b_id as string) ?? 'TBD',
        roundFormat: (match.round_format as 3 | 5) ?? 3,
        specialOutcome: (match.special_outcome as string | null) ?? null,
        specialOutcomeTeamId: (match.special_outcome_team_id as string | null) ?? null,
        rounds: roundsByMatch.get(match.id as string) ?? [],
        miniGameScores: miniGameByMatch.get(match.id as string) ?? [],
        currentRoundScores: { teamA: 0, teamB: 0 },
        nextMatch: null,
      })
      matchesByArena.set(arenaNumber, list)
    }
  }

  // Compute current round scores and find next match per dohyo
  for (const [_arenaNumber, matches] of matchesByArena) {
    matches.sort((a, b) => a.matchOrder - b.matchOrder)

    for (let i = 0; i < matches.length; i++) {
      const match = matches[i]
      let teamAWins = 0
      let teamBWins = 0

      for (const round of match.rounds) {
        if (round.isSuddenDeath) continue
        if (round.outcome === 'win_a') teamAWins++
        else if (round.outcome === 'win_b') teamBWins++
      }
      match.currentRoundScores = { teamA: teamAWins, teamB: teamBWins }

      // Find next match (scheduled or called) on this dohyo
      for (let j = i + 1; j < matches.length; j++) {
        if (matches[j].status === 'scheduled' || matches[j].status === 'called') {
          match.nextMatch = {
            teamAName: matches[j].teamAName,
            teamBName: matches[j].teamBName,
            matchOrder: matches[j].matchOrder,
          }
          break
        }
      }
    }
  }

  // Ensure all 6 dohyos exist, fill with empty if missing
  const result: DohyoMatch[] = []
  for (let n = 1; n <= 6; n++) {
    const matches = matchesByArena.get(n) ?? []
    if (matches.length > 0) {
      // Show the current/called/in_progress match first, then upcoming
      const active = matches.find((m) => ['called', 'in_progress'].includes(m.status))
      const next = matches.find((m) => m.status === 'scheduled')
      const others = matches.filter((m) => !['called', 'in_progress', 'scheduled'].includes(m.status))

      if (active) result.push(active)
      if (next) result.push(next)
      result.push(...others)
    } else {
      // Empty dohyo
      result.push({
        id: '',
        arenaNumber: n,
        arenaName: null,
        matchOrder: 0,
        status: 'scheduled',
        teamAId: '',
        teamAName: '—',
        teamBId: '',
        teamBName: '—',
        roundFormat: 3,
        specialOutcome: null,
        specialOutcomeTeamId: null,
        rounds: [],
        miniGameScores: [],
        currentRoundScores: { teamA: 0, teamB: 0 },
        nextMatch: null,
      })
    }
  }

  return result
}

/** Phase 1 standings for the big screen. */
export type BigScreenPhase1Standing = {
  teamId: string
  teamName: string
  level: number | null
  points: number
  miniGamePoints: number
  warnings: number
  matchesPlayed: number
  rank: number | null
  qualifies: boolean
  unresolvedTie: boolean
}

export async function fetchPhase1Standings(): Promise<{
  standings: BigScreenPhase1Standing[]
  cutoff: number
  totalTeams: number
}> {
  const { data: phase1Phase } = await supabase.from('phases').select('id').eq('key', 'phase_1').maybeSingle()
  if (!phase1Phase?.id) return { standings: [], cutoff: 15, totalTeams: 0 }

  const [teamsResult, matchesResult] = await Promise.all([
    supabase.from('teams').select('id, name, level'),
    supabase
      .from('matches')
      .select(
        'id, team_a_id, team_b_id, status, match_type, special_outcome, special_outcome_team_id, awarded_points_a, awarded_points_b, round_format'
      )
      .eq('phase_id', phase1Phase.id)
      .eq('match_type', 'normal'),
  ])

  throwIfError(teamsResult.error)
  throwIfError(matchesResult.error)

  if (!matchesResult.data || matchesResult.data.length === 0) {
    const standings = (teamsResult.data ?? []).map((t) => ({
      teamId: t.id as string,
      teamName: t.name as string,
      level: (t.level as number | null) ?? null,
      points: 0,
      miniGamePoints: 0,
      warnings: 0,
      matchesPlayed: 0,
      rank: null,
      qualifies: false,
      unresolvedTie: false,
    }))
    return { standings, cutoff: 15, totalTeams: standings.length }
  }

  const matchIds = matchesResult.data.map((m) => m.id as string)
  const [roundsResult, miniGameResult, warningsResult] = await Promise.all([
    supabase.from('match_rounds').select('match_id, round_number, outcome, is_sudden_death').in('match_id', matchIds),
    supabase.from('mini_game_scores').select('match_id, team_id, points').in('match_id', matchIds),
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
    list.push({ teamId: score.team_id as string, points: score.points as number })
    miniGameByMatch.set(score.match_id as string, list)
  }

  const warningsByMatch = new Map<string, StandingMatchInput['warnings']>()
  for (const warning of warningsResult.data ?? []) {
    const list = warningsByMatch.get(warning.match_id as string) ?? []
    list.push({ teamId: warning.team_id as string })
    warningsByMatch.set(warning.match_id as string, list)
  }

  const teamLevelMap = new Map((teamsResult.data ?? []).map((t) => [t.id as string, (t.level as number | null) ?? null]))

  const teamsInput: TeamInput[] = (teamsResult.data ?? []).map((t) => ({ id: t.id as string, name: t.name as string }))
  const matchInputs: StandingMatchInput[] = matchesResult.data.map((m) => ({
    id: m.id as string,
    teamAId: m.team_a_id as string,
    teamBId: m.team_b_id as string,
    status: m.status as StandingMatchInput['status'],
    matchType: m.match_type as StandingMatchInput['matchType'],
    roundFormat: m.round_format as 3 | 5,
    specialOutcome: (m.special_outcome as StandingMatchInput['specialOutcome']) ?? null,
    specialOutcomeTeamId: (m.special_outcome_team_id as string | null) ?? null,
    awardedPointsA: (m.awarded_points_a as number | null) ?? null,
    awardedPointsB: (m.awarded_points_b as number | null) ?? null,
    rounds: roundsByMatch.get(m.id as string) ?? [],
    miniGameScores: miniGameByMatch.get(m.id as string) ?? [],
    warnings: warningsByMatch.get(m.id as string) ?? [],
  }))

  const computed = computePhaseStandings({ teams: teamsInput, matches: matchInputs, qualifyCount: 15 })

  const standings: BigScreenPhase1Standing[] = computed.standings.map((row) => ({
    teamId: row.teamId,
    teamName: teamsInput.find((t) => t.id === row.teamId)?.name ?? row.teamId,
    level: teamLevelMap.get(row.teamId) ?? null,
    points: row.points,
    miniGamePoints: row.miniGamePoints,
    warnings: row.warnings,
    matchesPlayed: row.matchesPlayed,
    rank: row.rank,
    qualifies: row.qualifies,
    unresolvedTie: row.unresolvedTie,
  }))

  return { standings, cutoff: computed.cutoff.position, totalTeams: teamsInput.length }
}

/** Group table for big screen. */
export type BigScreenGroupTable = {
  groupLabel: string
  groupId: string
  teams: Array<{
    teamId: string
    teamName: string
    level: number | null
    points: number
    miniGamePoints: number
    warnings: number
    matchesPlayed: number
    rank: number | null
    qualifies: boolean
    unresolvedTie: boolean
  }>
}

export async function fetchAllGroups(): Promise<BigScreenGroupTable[]> {
  const { data: groupPhase } = await supabase.from('phases').select('id').eq('key', 'group').maybeSingle()
  if (!groupPhase?.id) return []

  const [groupsResult, membersResult] = await Promise.all([
    supabase.from('groups').select('id, label').order('label'),
    supabase.from('group_members').select('group_id, team_id'),
  ])

  throwIfError(groupsResult.error)
  throwIfError(membersResult.error)

  const groups = groupsResult.data ?? []
  const members = membersResult.data ?? []

  const allTeamIds = members.map((m) => m.team_id as string)
  const { data: teamsResult } = await supabase.from('teams').select('id, name, level').in('id', allTeamIds)

  const teamById = new Map((teamsResult ?? []).map((t) => [t.id as string, { name: t.name as string, level: t.level as number | null }]))

  const result: BigScreenGroupTable[] = []

  for (const group of groups) {
    const groupMembers = members.filter((m) => m.group_id === group.id).map((m) => m.team_id as string)
    if (groupMembers.length === 0) continue

    const { data: matchesResult } = await supabase
      .from('matches')
      .select(
        'id, team_a_id, team_b_id, status, match_type, special_outcome, special_outcome_team_id, awarded_points_a, awarded_points_b, round_format'
      )
      .eq('group_id', group.id)
      .eq('match_type', 'normal')

    if (!matchesResult || matchesResult.length === 0) {
      result.push({
        groupLabel: group.label as string,
        groupId: group.id as string,
        teams: groupMembers.map((teamId) => {
          const t = teamById.get(teamId) ?? { name: 'Unknown', level: null }
          return {
            teamId,
            teamName: t.name,
            level: t.level,
            points: 0,
            miniGamePoints: 0,
            warnings: 0,
            matchesPlayed: 0,
            rank: null,
            qualifies: false,
            unresolvedTie: false,
          }
        }),
      })
      continue
    }

    const matchIds = matchesResult.map((m) => m.id as string)
    const [roundsResult, miniGameResult, warningsResult] = await Promise.all([
      supabase.from('match_rounds').select('match_id, round_number, outcome, is_sudden_death').in('match_id', matchIds),
      supabase.from('mini_game_scores').select('match_id, team_id, points').in('match_id', matchIds),
      supabase.from('warnings').select('match_id, team_id').in('match_id', matchIds),
    ])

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
      list.push({ teamId: score.team_id as string, points: score.points as number })
      miniGameByMatch.set(score.match_id as string, list)
    }

    const warningsByMatch = new Map<string, StandingMatchInput['warnings']>()
    for (const warning of warningsResult.data ?? []) {
      const list = warningsByMatch.get(warning.match_id as string) ?? []
      list.push({ teamId: warning.team_id as string })
      warningsByMatch.set(warning.match_id as string, list)
    }

    const teamsInput: TeamInput[] = groupMembers.map((id) => ({ id, name: teamById.get(id)?.name ?? id }))
    const matchInputs: StandingMatchInput[] = matchesResult.map((m) => ({
      id: m.id as string,
      teamAId: m.team_a_id as string,
      teamBId: m.team_b_id as string,
      status: m.status as StandingMatchInput['status'],
      matchType: m.match_type as StandingMatchInput['matchType'],
      roundFormat: m.round_format as 3 | 5,
      specialOutcome: (m.special_outcome as StandingMatchInput['specialOutcome']) ?? null,
      specialOutcomeTeamId: (m.special_outcome_team_id as string | null) ?? null,
      awardedPointsA: (m.awarded_points_a as number | null) ?? null,
      awardedPointsB: (m.awarded_points_b as number | null) ?? null,
      rounds: roundsByMatch.get(m.id as string) ?? [],
      miniGameScores: miniGameByMatch.get(m.id as string) ?? [],
      warnings: warningsByMatch.get(m.id as string) ?? [],
    }))

    const computed = computePhaseStandings({ teams: teamsInput, matches: matchInputs })

    result.push({
      groupLabel: group.label as string,
      groupId: group.id as string,
      teams: computed.standings.map((row) => {
        const t = teamById.get(row.teamId) ?? { name: 'Unknown', level: null }
        return {
          teamId: row.teamId,
          teamName: t.name,
          level: t.level,
          points: row.points,
          miniGamePoints: row.miniGamePoints,
          warnings: row.warnings,
          matchesPlayed: row.matchesPlayed,
          rank: row.rank,
          qualifies: row.qualifies,
          unresolvedTie: row.unresolvedTie,
        }
      }),
    })
  }

  return result
}

/** Runners-up table for big screen. */
export type BigScreenRunnerUp = {
  groupLabel: string
  teamId: string
  teamName: string
  level: number | null
  points: number
  miniGamePoints: number
  warnings: number
  rankInGroup: number | null
  qualifies: boolean
}

export async function fetchRunnersUp(): Promise<BigScreenRunnerUp[]> {
  const groups = await fetchAllGroups()
  const runnersUp: BigScreenRunnerUp[] = []

  for (const group of groups) {
    const secondPlace = group.teams.find((t) => t.rank === 2)
    if (secondPlace) {
      runnersUp.push({
        groupLabel: group.groupLabel,
        teamId: secondPlace.teamId,
        teamName: secondPlace.teamName,
        level: secondPlace.level,
        points: secondPlace.points,
        miniGamePoints: secondPlace.miniGamePoints,
        warnings: secondPlace.warnings,
        rankInGroup: secondPlace.rank,
        qualifies: secondPlace.qualifies,
      })
    }
  }

  // Sort by qualification criteria: points desc, mini-game desc, warnings asc
  runnersUp.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points
    if (b.miniGamePoints !== a.miniGamePoints) return b.miniGamePoints - a.miniGamePoints
    return a.warnings - b.warnings
  })

  // Top 3 qualify
  return runnersUp.map((r, i) => ({ ...r, qualifies: i < 3 }))
}

/** Knockout bracket for big screen. */
export type BigScreenKnockoutBracket = ResolvedKnockoutBracket | null

export async function fetchKnockoutBracket(): Promise<BigScreenKnockoutBracket> {
  const { data: phase } = await supabase.from('phases').select('id').eq('key', 'knockout').maybeSingle()
  if (!phase?.id) return null

  const { data: bracket } = await supabase
    .from('knockout_brackets')
    .select('id, locked, locked_at')
    .eq('phase_id', phase.id)
    .maybeSingle()

  if (!bracket?.id) return null

  const { data: slots } = await supabase.from('knockout_slots').select('slot, team_id').eq('bracket_id', bracket.id)
  const { data: matches } = await supabase
    .from('matches')
    .select('id, team_a_id, team_b_id, status, bracket_match_key, round_format')
    .eq('phase_id', phase.id)
    .not('bracket_match_key', 'is', null)

  const matchIds = (matches ?? []).map((m) => m.id as string)
  const [roundsResult, miniGameResult] = await Promise.all([
    matchIds.length > 0
      ? supabase
          .from('match_rounds')
          .select('match_id, round_number, outcome, is_sudden_death')
          .in('match_id', matchIds)
      : Promise.resolve({ data: [], error: null }),
    matchIds.length > 0
      ? supabase
          .from('mini_game_scores')
          .select('match_id, team_id, points')
          .in('match_id', matchIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  const roundsByMatch = new Map<string, KnockoutMatchInput['rounds']>()
  for (const round of roundsResult.data ?? []) {
    const list = roundsByMatch.get(round.match_id as string) ?? []
    list.push({
      roundNumber: round.round_number as number,
      outcome: round.outcome as 'win_a' | 'win_b' | 'draw',
      isSuddenDeath: round.is_sudden_death as boolean,
    })
    roundsByMatch.set(round.match_id as string, list)
  }

  const miniGameByMatch = new Map<string, KnockoutMatchInput['miniGameScores']>()
  for (const score of miniGameResult.data ?? []) {
    const list = miniGameByMatch.get(score.match_id as string) ?? []
    list.push({ teamId: score.team_id as string, points: score.points as number })
    miniGameByMatch.set(score.match_id as string, list)
  }

  const emptySlots: QuarterFinalSlots = Object.fromEntries(
    QUARTER_FINAL_SLOTS.map((slot) => [slot, null])
  ) as QuarterFinalSlots
  for (const slot of slots ?? []) {
    emptySlots[slot.slot as keyof QuarterFinalSlots] = (slot.team_id as string | null) ?? null
  }

  const matchesInput: Partial<Record<KnockoutMatchId, KnockoutMatchInput>> = {}
  for (const match of matches ?? []) {
    const key = match.bracket_match_key as KnockoutMatchId
    matchesInput[key] = {
      id: key,
      teamAId: match.team_a_id as string,
      teamBId: match.team_b_id as string,
      status: match.status as KnockoutMatchInput['status'],
      rounds: roundsByMatch.get(match.id as string) ?? [],
      miniGameScores: miniGameByMatch.get(match.id as string) ?? [],
    }
  }

  const bracketInput = {
    ...createEmptyKnockoutBracket(),
    locked: bracket.locked,
    lockedAt: bracket.locked_at,
    slots: emptySlots,
    matches: matchesInput,
  }

  return resolveKnockoutBracket(bracketInput)
}

/** All big screen data in one fetch (for initial load). */
export type BigScreenData = {
  dohyos: DohyoMatch[]
  phase1: { standings: BigScreenPhase1Standing[]; cutoff: number; totalTeams: number }
  groups: BigScreenGroupTable[]
  runnersUp: BigScreenRunnerUp[]
  knockout: BigScreenKnockoutBracket
  timestamp: number
}

export async function fetchAllBigScreenData(): Promise<BigScreenData> {
  const [dohyos, phase1, groups, runnersUp, knockout] = await Promise.all([
    fetchDohyosData(),
    fetchPhase1Standings(),
    fetchAllGroups(),
    fetchRunnersUp(),
    fetchKnockoutBracket(),
  ])

  return {
    dohyos,
    phase1,
    groups,
    runnersUp,
    knockout,
    timestamp: Date.now(),
  }
}

/** Supabase realtime channel for live updates with connection state tracking. */
export function createBigScreenChannel(
  onUpdate: () => void,
  onConnectionChange?: (status: 'connected' | 'disconnected' | 'connecting') => void,
): { unsubscribe: () => void } {
  const channel = supabase
    .channel('big-screen-updates')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'matches' },
      () => onUpdate(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'match_rounds' },
      () => onUpdate(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'mini_game_scores' },
      () => onUpdate(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'warnings' },
      () => onUpdate(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'knockout_slots' },
      () => onUpdate(),
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'knockout_brackets' },
      () => onUpdate(),
    )
    .subscribe((status) => {
      switch (status) {
        case 'SUBSCRIBED': {
          console.log('[BigScreen] Realtime subscribed')
          onConnectionChange?.('connected')
          break
        }
        case 'CHANNEL_ERROR': {
          console.error('[BigScreen] Realtime error')
          onConnectionChange?.('disconnected')
          break
        }
        case 'TIMED_OUT': {
          console.warn('[BigScreen] Realtime timed out')
          onConnectionChange?.('disconnected')
          break
        }
        case 'CLOSED': {
          console.log('[BigScreen] Realtime closed')
          onConnectionChange?.('disconnected')
          break
        }
      }
    })

  // Supabase client handles automatic reconnection, but we can track it
  return {
    unsubscribe: () => {
      supabase.removeChannel(channel)
    },
  }
}