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

/** The team ID of the currently signed-in participant (from profile). */
export async function fetchMyTeamId(): Promise<string | null> {
  const { data, error } = await supabase.rpc('current_team_id')
  if (error) throw new Error(error.message)
  return (data as string | null) ?? null
}

/** Basic team info for the header. */
export type MyTeamInfo = {
  id: string
  name: string
  status: string
  level: number | null
}

export async function fetchMyTeamInfo(): Promise<MyTeamInfo | null> {
  const teamId = await fetchMyTeamId()
  if (!teamId) return null

  const { data, error } = await supabase
    .from('teams')
    .select('id, name, status, level')
    .eq('id', teamId)
    .maybeSingle()

  throwIfError(error)
  if (!data) return null

  return {
    id: data.id as string,
    name: data.name as string,
    status: data.status as string,
    level: (data.level as number | null) ?? null,
  }
}

/** A match with all details the participant needs. */
export type ParticipantMatch = {
  id: string
  phaseKey: 'phase_1' | 'group' | 'knockout'
  phaseLabel: string
  stage: string
  groupLabel: string | null
  arenaId: string | null
  arenaNumber: number | null
  arenaName: string | null
  matchOrder: number
  status: MatchStatus
  isTeamA: boolean
  opponentId: string
  opponentName: string
  /** For Phase 1 and group: 3. For knockout QF/SF: 3, Final: 5. */
  roundFormat: 3 | 5
  specialOutcome: string | null
  specialOutcomeTeamId: string | null
  rounds: Array<{
    roundNumber: number
    outcome: 'win_a' | 'win_b' | 'draw'
    isSuddenDeath: boolean
    reason: string | null
  }>
  miniGameScores: Array<{ teamId: string; points: number }>
  warnings: Array<{ teamId: string; reason: string }>
  /** Derived from rounds + special outcome. */
  roundWins: number
  roundLosses: number
  roundDraws: number
  miniGamePoints: number
  warningsCount: number
  points: number
  /** The team's perspective: 'win' | 'loss' | 'draw' | 'no_show' | 'both_lose' | 'disqualification' | null */
  resultKind: string | null
}

/**
 * Fetches all matches for the current participant's team across all phases.
 * Includes rounds, mini-game scores, warnings, and derived results.
 * Lightweight: only loads this team's matches.
 */
export async function fetchMyMatches(): Promise<ParticipantMatch[]> {
  const teamId = await fetchMyTeamId()
  if (!teamId) return []

  // Get all phases
  const { data: phases, error: phasesError } = await supabase
    .from('phases')
    .select('id, key, name')
    .in('key', ['phase_1', 'group', 'knockout'])

  throwIfError(phasesError)
  if (!phases || phases.length === 0) return []

  // Get all matches where this team participates
  const phaseIds = phases.map((p) => p.id as string)
  const { data: matches, error: matchesError } = await supabase
    .from('matches')
    .select(
      'id, phase_id, stage, group_id, arena_id, team_a_id, team_b_id, match_order, status, round_format, special_outcome, special_outcome_team_id, bracket_match_key, awarded_points_a, awarded_points_b'
    )
    .in('phase_id', phaseIds)
    .or(`team_a_id.eq.${teamId},team_b_id.eq.${teamId}`)
    .order('match_order')
    .order('created_at')

  throwIfError(matchesError)
  if (!matches || matches.length === 0) return []

  const matchIds = matches.map((m) => m.id as string)

  // Fetch related data in parallel
  const [roundsResult, miniGameResult, warningsResult, arenasResult, teamsResult, groupsResult] =
    await Promise.all([
      supabase
        .from('match_rounds')
        .select('match_id, round_number, outcome, is_sudden_death, reason')
        .in('match_id', matchIds)
        .order('round_number'),
      supabase
        .from('mini_game_scores')
        .select('match_id, team_id, points')
        .in('match_id', matchIds),
      supabase
        .from('warnings')
        .select('match_id, team_id, reason')
        .in('match_id', matchIds),
      supabase.from('arenas').select('id, number, name'),
      supabase.from('teams').select('id, name'),
      supabase.from('groups').select('id, label'),
    ])

  throwIfError(roundsResult.error)
  throwIfError(miniGameResult.error)
  throwIfError(warningsResult.error)
  throwIfError(arenasResult.error)
  throwIfError(teamsResult.error)
  throwIfError(groupsResult.error)

  const roundsByMatch = new Map<string, ParticipantMatch['rounds']>()
  for (const round of roundsResult.data ?? []) {
    const list = roundsByMatch.get(round.match_id as string) ?? []
    list.push({
      roundNumber: round.round_number as number,
      outcome: round.outcome as 'win_a' | 'win_b' | 'draw',
      isSuddenDeath: round.is_sudden_death as boolean,
      reason: (round.reason as string | null) ?? null,
    })
    roundsByMatch.set(round.match_id as string, list)
  }

  const miniGameByMatch = new Map<string, ParticipantMatch['miniGameScores']>()
  for (const score of miniGameResult.data ?? []) {
    const list = miniGameByMatch.get(score.match_id as string) ?? []
    list.push({ teamId: score.team_id as string, points: score.points as number })
    miniGameByMatch.set(score.match_id as string, list)
  }

  const warningsByMatch = new Map<string, ParticipantMatch['warnings']>()
  for (const warning of warningsResult.data ?? []) {
    const list = warningsByMatch.get(warning.match_id as string) ?? []
    list.push({ teamId: warning.team_id as string, reason: warning.reason as string })
    warningsByMatch.set(warning.match_id as string, list)
  }

  const arenaById = new Map(
    (arenasResult.data ?? []).map((a) => [a.id as string, { number: a.number as number, name: a.name as string }])
  )
  const teamById = new Map((teamsResult.data ?? []).map((t) => [t.id as string, t.name as string]))
  const groupById = new Map((groupsResult.data ?? []).map((g) => [g.id as string, g.label as string]))
  const phaseById = new Map(phases.map((p) => [p.id as string, { key: p.key as string, name: p.name as string }]))

  // Build participant matches with derived data
  return matches.map((match) => {
    const phase = phaseById.get(match.phase_id as string)!
    const isTeamA = match.team_a_id === teamId
    const opponentId = isTeamA ? (match.team_b_id as string) : (match.team_a_id as string)
    const rounds = roundsByMatch.get(match.id as string) ?? []
    const miniGameScores = miniGameByMatch.get(match.id as string) ?? []
    const warnings = warningsByMatch.get(match.id as string) ?? []
    const arena = match.arena_id ? arenaById.get(match.arena_id as string) ?? null : null

    // Compute round wins/losses/draws from this team's perspective
    let roundWins = 0
    let roundLosses = 0
    let roundDraws = 0
    for (const round of rounds) {
      if (round.isSuddenDeath) continue // sudden death handled separately in knockout logic
      if (isTeamA) {
        if (round.outcome === 'win_a') roundWins++
        else if (round.outcome === 'win_b') roundLosses++
        else roundDraws++
      } else {
        if (round.outcome === 'win_b') roundWins++
        else if (round.outcome === 'win_a') roundLosses++
        else roundDraws++
      }
    }

    // Mini-game points for this team
    const miniGamePoints = miniGameScores
      .filter((s) => s.teamId === teamId)
      .reduce((sum, s) => sum + s.points, 0)

    // Warnings for this team
    const warningsCount = warnings.filter((w) => w.teamId === teamId).length

    // Determine result kind from special outcome or rounds
    let resultKind: ParticipantMatch['resultKind'] = null
    let points = 0

    if (match.special_outcome === 'no_show') {
      resultKind = match.special_outcome_team_id === teamId ? 'no_show' : 'win'
      points = match.special_outcome_team_id === teamId ? 0 : 3
    } else if (match.special_outcome === 'both_lose') {
      resultKind = 'both_lose'
      points = 0
    } else if (match.special_outcome === 'disqualification') {
      resultKind = 'disqualification'
      const awardedA = (match.awarded_points_a as number | null) ?? 0
      const awardedB = (match.awarded_points_b as number | null) ?? 0
      points = isTeamA ? awardedA : awardedB
    } else if (match.status === 'finished') {
      if (roundWins > roundLosses) {
        resultKind = 'win'
        points = 3
      } else if (roundLosses > roundWins) {
        resultKind = 'loss'
        points = 0
      } else {
        resultKind = 'draw'
        points = 1
      }
    }

    return {
      id: match.id as string,
      phaseKey: phase.key as 'phase_1' | 'group' | 'knockout',
      phaseLabel: phase.name,
      stage: match.stage as string,
      groupLabel: match.group_id ? groupById.get(match.group_id as string) ?? null : null,
      arenaId: (match.arena_id as string | null) ?? null,
      arenaNumber: arena?.number ?? null,
      arenaName: arena?.name ?? null,
      matchOrder: match.match_order as number,
      status: match.status as MatchStatus,
      isTeamA,
      opponentId,
      opponentName: teamById.get(opponentId) ?? 'Unknown',
      roundFormat: (match.round_format as 3 | 5) ?? 3,
      specialOutcome: (match.special_outcome as string | null) ?? null,
      specialOutcomeTeamId: (match.special_outcome_team_id as string | null) ?? null,
      rounds,
      miniGameScores,
      warnings,
      roundWins,
      roundLosses,
      roundDraws,
      miniGamePoints,
      warningsCount,
      points,
      resultKind,
    }
  })
}

/** Group table row for the participant's group. */
export type GroupTableRow = {
  teamId: string
  teamName: string
  isMe: boolean
  level: number | null
  points: number
  miniGamePoints: number
  warnings: number
  matchesPlayed: number
  rank: number | null
  qualifies: boolean
  unresolvedTie: boolean
}

/** Participant's group info. */
export type MyGroupInfo = {
  groupLabel: string | null
  groupId: string | null
  table: GroupTableRow[]
}

/**
 * Fetches the participant's group table (if group phase exists and they're in a group).
 * Computes standings from raw match data for just that group.
 */
export async function fetchMyGroupInfo(): Promise<MyGroupInfo | null> {
  const teamId = await fetchMyTeamId()
  if (!teamId) return null

  // Find the group phase
  const { data: groupPhase, error: phaseError } = await supabase
    .from('phases')
    .select('id')
    .eq('key', 'group')
    .maybeSingle()

  throwIfError(phaseError)
  if (!groupPhase?.id) return null

  // Check if this team is in a group
  const { data: member, error: memberError } = await supabase
    .from('group_members')
    .select('group_id')
    .eq('team_id', teamId)
    .maybeSingle()

  throwIfError(memberError)
  if (!member?.group_id) return null

  // Get all teams in this group
  const { data: members, error: membersError } = await supabase
    .from('group_members')
    .select('group_id, team_id')
    .eq('group_id', member.group_id)

  throwIfError(membersError)
  const teamIds = (members ?? []).map((m) => m.team_id as string)

  // Get group label
  const { data: group, error: groupError } = await supabase
    .from('groups')
    .select('id, label')
    .eq('id', member.group_id)
    .maybeSingle()

  throwIfError(groupError)

  // Get all matches in this group
  const { data: matches, error: matchesError } = await supabase
    .from('matches')
    .select(
      'id, team_a_id, team_b_id, status, match_type, special_outcome, special_outcome_team_id, awarded_points_a, awarded_points_b, round_format'
    )
    .eq('group_id', member.group_id)
    .eq('match_type', 'normal')

  throwIfError(matchesError)
  if (!matches || matches.length === 0) {
    // No matches yet, return empty table
    const { data: teams } = await supabase
      .from('teams')
      .select('id, name, level')
      .in('id', teamIds)
    return {
      groupLabel: group?.label as string ?? null,
      groupId: member.group_id as string,
      table: (teams ?? []).map((t) => ({
        teamId: t.id as string,
        teamName: t.name as string,
        isMe: t.id === teamId,
        level: (t.level as number | null) ?? null,
        points: 0,
        miniGamePoints: 0,
        warnings: 0,
        matchesPlayed: 0,
        rank: null,
        qualifies: false,
        unresolvedTie: false,
      })),
    }
  }

  // Fetch rounds, mini-game, warnings for these matches
  const matchIds = matches.map((m) => m.id as string)
  const [roundsResult, miniGameResult, warningsResult, teamsResult] = await Promise.all([
    supabase.from('match_rounds').select('match_id, round_number, outcome, is_sudden_death').in('match_id', matchIds),
    supabase.from('mini_game_scores').select('match_id, team_id, points').in('match_id', matchIds),
    supabase.from('warnings').select('match_id, team_id, reason').in('match_id', matchIds),
    supabase.from('teams').select('id, name, level').in('id', teamIds),
  ])

  throwIfError(roundsResult.error)
  throwIfError(miniGameResult.error)
  throwIfError(warningsResult.error)
  throwIfError(teamsResult.error)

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

  const teamsInput: TeamInput[] = (teamsResult.data ?? []).map((t) => ({
    id: t.id as string,
    name: t.name as string,
  }))

  const matchInputs: StandingMatchInput[] = matches.map((m) => ({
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

  const standings = computePhaseStandings({ teams: teamsInput, matches: matchInputs })

  const teamById = new Map(teamsInput.map((t) => [t.id, t.name]))
  const teamLevel = new Map((teamsResult.data ?? []).map((t) => [t.id as string, (t.level as number | null) ?? null]))

  return {
    groupLabel: group?.label as string ?? null,
    groupId: member.group_id as string,
    table: standings.standings.map((row) => ({
      teamId: row.teamId,
      teamName: teamById.get(row.teamId) ?? row.teamId,
      isMe: row.teamId === teamId,
      level: teamLevel.get(row.teamId) ?? null,
      points: row.points,
      miniGamePoints: row.miniGamePoints,
      warnings: row.warnings,
      matchesPlayed: row.matchesPlayed,
      rank: row.rank,
      qualifies: row.qualifies,
      unresolvedTie: row.unresolvedTie,
    })),
  }
}

/** Participant's Phase 1 standings summary. */
export type MyPhase1Standing = {
  rank: number | null
  points: number
  miniGamePoints: number
  warnings: number
  matchesPlayed: number
  qualifies: boolean
  unresolvedTie: boolean
  cutoff: number
  totalTeams: number
}

/** Fetches the participant's Phase 1 standing. */
export async function fetchMyPhase1Standing(): Promise<MyPhase1Standing | null> {
  const teamId = await fetchMyTeamId()
  if (!teamId) return null

  const { data: phase1Phase, error: phaseError } = await supabase
    .from('phases')
    .select('id')
    .eq('key', 'phase_1')
    .maybeSingle()

  throwIfError(phaseError)
  if (!phase1Phase?.id) return null

  // Get all teams and matches for Phase 1
  const { data: teams, error: teamsError } = await supabase
    .from('teams')
    .select('id, name')

  throwIfError(teamsError)
  if (!teams || teams.length === 0) return null

  const { data: matches, error: matchesError } = await supabase
    .from('matches')
    .select(
      'id, team_a_id, team_b_id, status, match_type, special_outcome, special_outcome_team_id, awarded_points_a, awarded_points_b, round_format'
    )
    .eq('phase_id', phase1Phase.id)
    .eq('match_type', 'normal')

  throwIfError(matchesError)
  if (!matches || matches.length === 0) {
    return {
      rank: null,
      points: 0,
      miniGamePoints: 0,
      warnings: 0,
      matchesPlayed: 0,
      qualifies: false,
      unresolvedTie: false,
      cutoff: 15,
      totalTeams: teams.length,
    }
  }

  const matchIds = matches.map((m) => m.id as string)
  const [roundsResult, miniGameResult, warningsResult] = await Promise.all([
    supabase.from('match_rounds').select('match_id, round_number, outcome, is_sudden_death').in('match_id', matchIds),
    supabase.from('mini_game_scores').select('match_id, team_id, points').in('match_id', matchIds),
    supabase.from('warnings').select('match_id, team_id, reason').in('match_id', matchIds),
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

  const teamsInput: TeamInput[] = teams.map((t) => ({ id: t.id as string, name: t.name as string }))
  const matchInputs: StandingMatchInput[] = matches.map((m) => ({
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

  const standings = computePhaseStandings({ teams: teamsInput, matches: matchInputs, qualifyCount: 15 })
  const myRow = standings.standings.find((r) => r.teamId === teamId)

  if (!myRow) {
    return {
      rank: null,
      points: 0,
      miniGamePoints: 0,
      warnings: 0,
      matchesPlayed: 0,
      qualifies: false,
      unresolvedTie: false,
      cutoff: 15,
      totalTeams: teams.length,
    }
  }

  return {
    rank: myRow.rank,
    points: myRow.points,
    miniGamePoints: myRow.miniGamePoints,
    warnings: myRow.warnings,
    matchesPlayed: myRow.matchesPlayed,
    qualifies: myRow.qualifies,
    unresolvedTie: myRow.unresolvedTie,
    cutoff: standings.cutoff.position,
    totalTeams: teams.length,
  }
}

/** Knockout bracket for participant view (simplified). */
export type MyKnockoutBracket = ResolvedKnockoutBracket | null

/** Fetches the knockout bracket if it exists. */
export async function fetchKnockoutBracket(): Promise<MyKnockoutBracket> {
  const { data: phase, error: phaseError } = await supabase
    .from('phases')
    .select('id')
    .eq('key', 'knockout')
    .maybeSingle()

  throwIfError(phaseError)
  if (!phase?.id) return null

  const { data: bracket, error: bracketError } = await supabase
    .from('knockout_brackets')
    .select('id, locked, locked_at')
    .eq('phase_id', phase.id)
    .maybeSingle()

  throwIfError(bracketError)
  if (!bracket?.id) return null

  const { data: slots, error: slotsError } = await supabase
    .from('knockout_slots')
    .select('slot, team_id')
    .eq('bracket_id', bracket.id)

  throwIfError(slotsError)

  const { data: matches, error: matchesError } = await supabase
    .from('matches')
    .select(
      'id, team_a_id, team_b_id, status, bracket_match_key, round_format'
    )
    .eq('phase_id', phase.id)
    .not('bracket_match_key', 'is', null)

  throwIfError(matchesError)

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

  if (roundsResult.error) throw roundsResult.error
  if (miniGameResult.error) throw miniGameResult.error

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

/** The next upcoming match for the "called" banner. */
export type NextMatchBanner = {
  match: ParticipantMatch
  /** Seconds until the match if we had a schedule; for now just the match info. */
} | null

/**
 * Gets the next upcoming match for the participant (status = 'called' or 'in_progress'),
 * or the earliest scheduled match.
 */
export async function fetchNextMatchBanner(): Promise<NextMatchBanner> {
  const matches = await fetchMyMatches()
  if (matches.length === 0) return null

  // Priority: called > in_progress > scheduled (earliest matchOrder)
  const called = matches.find((m) => m.status === 'called')
  if (called) return { match: called }

  const inProgress = matches.find((m) => m.status === 'in_progress')
  if (inProgress) return { match: inProgress }

  const scheduled = matches
    .filter((m) => m.status === 'scheduled')
    .sort((a, b) => a.matchOrder - b.matchOrder)[0]
  if (scheduled) return { match: scheduled }

  return null
}