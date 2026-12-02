/**
 * Pure standings derivation.
 *
 * This module deliberately has no React, Supabase, or I/O dependency. It takes
 * raw rounds, mini-game scores, warnings, and special outcomes and computes:
 *
 *   - each match result, including the early-stop rule (2 of 3, 3 of 5);
 *   - each team's phase totals;
 *   - the SPEC tiebreaker order (points, mini-game points, warnings);
 *   - unresolved ties and optional playoff resolution;
 *   - the top-N cutoff and any unresolved tie that straddles it.
 *
 * Nothing here is stored. Calling it again with corrected raw data produces a
 * corrected ranking.
 */

export type StandingRoundOutcome = 'win_a' | 'win_b' | 'draw'

export type StandingSpecialOutcome =
  | 'no_show'
  | 'both_lose'
  | 'disqualification'

export type StandingMatchType = 'normal' | 'playoff'

export type StandingMatchStatus =
  | 'scheduled'
  | 'called'
  | 'in_progress'
  | 'finished'

export type StandingRoundInput = {
  roundNumber: number
  outcome: StandingRoundOutcome
  isSuddenDeath?: boolean
}

export type StandingMiniGameScoreInput = {
  teamId: string
  points: number
}

export type StandingWarningInput = {
  teamId: string
}

export type StandingMatchInput = {
  id: string
  teamAId: string
  teamBId: string
  status: StandingMatchStatus
  matchType?: StandingMatchType
  roundFormat?: 3 | 5
  specialOutcome?: StandingSpecialOutcome | null
  /** The absent team for no-show, or the disqualified team. */
  specialOutcomeTeamId?: string | null
  /** Admin-ordered points for a disqualification. */
  awardedPointsA?: number | null
  awardedPointsB?: number | null
  rounds?: StandingRoundInput[]
  miniGameScores?: StandingMiniGameScoreInput[]
  warnings?: StandingWarningInput[]
}

export type DerivedMatchKind =
  | 'win_a'
  | 'win_b'
  | 'draw'
  | 'no_show'
  | 'both_lose'
  | 'disqualification'

export type DerivedMatch = {
  matchId: string
  matchType: StandingMatchType
  isPlayoff: boolean
  kind: DerivedMatchKind
  winnerTeamId: string | null
  loserTeamId: string | null
  isDraw: boolean
  /** Round wins counted before the early stop. */
  roundsA: number
  roundsB: number
  drawnRounds: number
  roundsPlayed: number
  /** Recorded rounds after the match had already been decided. */
  ignoredRounds: number
  /** True once one team reached the majority for the format. */
  earlyStopped: boolean
  format: 3 | 5
  pointsA: number
  pointsB: number
  miniGamePointsA: number
  miniGamePointsB: number
  warningsA: number
  warningsB: number
}

export type TeamInput = {
  id: string
  name?: string
}

export type TeamStanding = {
  teamId: string
  teamName: string | null
  rank: number
  points: number
  miniGamePoints: number
  warnings: number
  matchesPlayed: number
  qualifies: boolean
  unresolvedTie: boolean
  resolvedByPlayoff: boolean
  tieGroupId: string | null
  tieGroupSize: number
}

export type UnresolvedTie = {
  rank: number
  teamIds: string[]
  touchesCutoff: boolean
}

export type StandingsCutoff = {
  /** The requested cutoff, normally 15. */
  position: number
  /** Teams currently inside the cutoff, in order. */
  teamIds: string[]
  /** True when an unresolved tie has teams on both sides of the cutoff. */
  unresolvedTie: boolean
}

export type PhaseStandings = {
  standings: TeamStanding[]
  matches: DerivedMatch[]
  cutoff: StandingsCutoff
  unresolvedTies: UnresolvedTie[]
}

/**
 * Aggregate stats for one team. `computePhaseStandings` builds these from raw
 * matches; other rankings (such as the cross-group runners-up table) can pass
 * their own rows to `rankStandingRows` and get the same tiebreaker order.
 */
export type StandingStatRow = {
  teamId: string
  teamName?: string | null
  points: number
  miniGamePoints: number
  warnings: number
  matchesPlayed?: number
}

type NormalizedStanding = {
  teamId: string
  teamName: string | null
  points: number
  miniGamePoints: number
  warnings: number
  matchesPlayed: number
}

export type DecisivePlayoff = {
  winnerTeamId: string
  loserTeamId: string
}

const WIN_POINTS = 3
const DRAW_POINTS = 1
const LOSS_POINTS = 0
const DEFAULT_QUALIFY_COUNT = 15

function formatFor(match: StandingMatchInput): 3 | 5 {
  return match.roundFormat === 5 ? 5 : 3
}

function majorityFor(format: 3 | 5): number {
  return Math.ceil(format / 2)
}

function sumMiniGamePoints(
  match: StandingMatchInput,
  teamId: string,
): number {
  return (match.miniGameScores ?? [])
    .filter((score) => score.teamId === teamId)
    .reduce((total, score) => total + score.points, 0)
}

function countWarnings(match: StandingMatchInput, teamId: string): number {
  return (match.warnings ?? []).filter((warning) => warning.teamId === teamId)
    .length
}

function countRounds(match: StandingMatchInput) {
  const format = formatFor(match)
  const majority = majorityFor(format)
  const ordered = [...(match.rounds ?? [])].sort(
    (left, right) => left.roundNumber - right.roundNumber,
  )

  let roundsA = 0
  let roundsB = 0
  let drawnRounds = 0
  let roundsPlayed = 0

  for (const round of ordered) {
    if (roundsA >= majority || roundsB >= majority) {
      break
    }

    roundsPlayed += 1

    if (round.outcome === 'win_a') {
      roundsA += 1
    } else if (round.outcome === 'win_b') {
      roundsB += 1
    } else {
      drawnRounds += 1
    }
  }

  const majorityReached = roundsA >= majority || roundsB >= majority

  return {
    format,
    roundsA,
    roundsB,
    drawnRounds,
    roundsPlayed,
    ignoredRounds: ordered.length - roundsPlayed,
    earlyStopped: majorityReached && roundsPlayed < format,
  }
}

/**
 * Derives one match from raw data.
 *
 * Special outcomes override round wins for points and winner, but the raw round
 * count is still reported. A no-show gives the present team 3 points and zeroes
 * both mini-game totals, as required by SPEC §6. A both-lose gives zero points
 * each but keeps any recorded mini-game totals; SPEC only zeroes mini-game
 * points for a no-show. A disqualification uses the admin's awarded points.
 */
export function deriveMatchResult(match: StandingMatchInput): DerivedMatch {
  const roundCount = countRounds(match)
  const miniGamePointsA = sumMiniGamePoints(match, match.teamAId)
  const miniGamePointsB = sumMiniGamePoints(match, match.teamBId)
  const warningsA = countWarnings(match, match.teamAId)
  const warningsB = countWarnings(match, match.teamBId)

  const base = {
    matchId: match.id,
    matchType: (match.matchType ?? 'normal') as StandingMatchType,
    isPlayoff: match.matchType === 'playoff',
    roundsA: roundCount.roundsA,
    roundsB: roundCount.roundsB,
    drawnRounds: roundCount.drawnRounds,
    roundsPlayed: roundCount.roundsPlayed,
    ignoredRounds: roundCount.ignoredRounds,
    earlyStopped: roundCount.earlyStopped,
    format: roundCount.format,
    miniGamePointsA,
    miniGamePointsB,
    warningsA,
    warningsB,
  }

  if (match.specialOutcome === 'no_show') {
    const absentTeamId = match.specialOutcomeTeamId ?? null
    let winnerTeamId: string | null = null
    let loserTeamId: string | null = null
    let pointsA = 0
    let pointsB = 0

    if (absentTeamId === match.teamAId) {
      winnerTeamId = match.teamBId
      loserTeamId = match.teamAId
      pointsB = WIN_POINTS
    } else if (absentTeamId === match.teamBId) {
      winnerTeamId = match.teamAId
      loserTeamId = match.teamBId
      pointsA = WIN_POINTS
    }

    return {
      ...base,
      kind: 'no_show',
      winnerTeamId,
      loserTeamId,
      isDraw: false,
      pointsA,
      pointsB,
      miniGamePointsA: 0,
      miniGamePointsB: 0,
    }
  }

  if (match.specialOutcome === 'both_lose') {
    return {
      ...base,
      kind: 'both_lose',
      winnerTeamId: null,
      loserTeamId: null,
      isDraw: false,
      pointsA: 0,
      pointsB: 0,
    }
  }

  if (match.specialOutcome === 'disqualification') {
    const pointsA = match.awardedPointsA ?? 0
    const pointsB = match.awardedPointsB ?? 0
    const winnerTeamId =
      pointsA > pointsB
        ? match.teamAId
        : pointsB > pointsA
          ? match.teamBId
          : null
    const loserTeamId =
      winnerTeamId === match.teamAId
        ? match.teamBId
        : winnerTeamId === match.teamBId
          ? match.teamAId
          : null

    return {
      ...base,
      kind: 'disqualification',
      winnerTeamId,
      loserTeamId,
      isDraw: false,
      pointsA,
      pointsB,
    }
  }

  if (roundCount.roundsA > roundCount.roundsB) {
    return {
      ...base,
      kind: 'win_a',
      winnerTeamId: match.teamAId,
      loserTeamId: match.teamBId,
      isDraw: false,
      pointsA: WIN_POINTS,
      pointsB: LOSS_POINTS,
    }
  }

  if (roundCount.roundsB > roundCount.roundsA) {
    return {
      ...base,
      kind: 'win_b',
      winnerTeamId: match.teamBId,
      loserTeamId: match.teamAId,
      isDraw: false,
      pointsA: LOSS_POINTS,
      pointsB: WIN_POINTS,
    }
  }

  return {
    ...base,
    kind: 'draw',
    winnerTeamId: null,
    loserTeamId: null,
    isDraw: true,
    pointsA: DRAW_POINTS,
    pointsB: DRAW_POINTS,
  }
}

function compareStats(left: NormalizedStanding, right: NormalizedStanding): number {
  return (
    right.points - left.points ||
    right.miniGamePoints - left.miniGamePoints ||
    left.warnings - right.warnings
  )
}

function compareStable(left: NormalizedStanding, right: NormalizedStanding): number {
  const leftName = left.teamName ?? left.teamId
  const rightName = right.teamName ?? right.teamId
  return leftName.localeCompare(rightName) || left.teamId.localeCompare(right.teamId)
}

function groupTies(rows: NormalizedStanding[]): NormalizedStanding[][] {
  const groups: NormalizedStanding[][] = []

  for (const row of rows) {
    const current = groups[groups.length - 1]
    if (current && compareStats(current[0], row) === 0) {
      current.push(row)
    } else {
      groups.push([row])
    }
  }

  return groups
}

/**
 * A playoff orders a tied group only when the decisive playoff results form a
 * single chain covering every team in the group. Anything less (one match in a
 * three-way tie, a cycle, conflicting results) stays unresolved.
 */
function orderByPlayoff(
  group: NormalizedStanding[],
  playoffs: DecisivePlayoff[],
): NormalizedStanding[] | null {
  if (group.length < 2) return group

  const ids = new Set(group.map((row) => row.teamId))
  const next = new Map<string, Set<string>>()
  const indegree = new Map<string, number>()

  for (const id of ids) {
    next.set(id, new Set())
    indegree.set(id, 0)
  }

  for (const playoff of playoffs) {
    if (!ids.has(playoff.winnerTeamId) || !ids.has(playoff.loserTeamId)) {
      continue
    }

    const outgoing = next.get(playoff.winnerTeamId)
    if (!outgoing || outgoing.has(playoff.loserTeamId)) continue

    outgoing.add(playoff.loserTeamId)
    indegree.set(
      playoff.loserTeamId,
      (indegree.get(playoff.loserTeamId) ?? 0) + 1,
    )
  }

  const starts = [...ids].filter((id) => (indegree.get(id) ?? 0) === 0)
  if (starts.length !== 1) return null

  const orderedIds: string[] = []
  const visited = new Set<string>()
  let current: string | undefined = starts[0]

  while (current && !visited.has(current)) {
    visited.add(current)
    orderedIds.push(current)

    const outgoing: string[] = [...(next.get(current) ?? [])]
    if (outgoing.length > 1) return null
    current = outgoing[0]
  }

  if (orderedIds.length !== group.length) return null

  const byId = new Map(group.map((row) => [row.teamId, row]))
  return orderedIds.map((id) => byId.get(id) as NormalizedStanding)
}

function ensureStanding(
  map: Map<string, NormalizedStanding>,
  teamId: string,
  nameById: Map<string, string>,
): NormalizedStanding {
  const existing = map.get(teamId)
  if (existing) return existing

  const created: NormalizedStanding = {
    teamId,
    teamName: nameById.get(teamId) ?? null,
    points: 0,
    miniGamePoints: 0,
    warnings: 0,
    matchesPlayed: 0,
  }
  map.set(teamId, created)
  return created
}

/**
 * Builds the standings for one phase.
 *
 * Only finished, non-playoff matches contribute points, mini-game points, and
 * warnings. Finished playoff matches are used solely to order a tied group.
 * Every team in `teams` appears, including teams with no matches. Match teams
 * not listed in `teams` are still included rather than silently dropped.
 */
export function computePhaseStandings({
  teams,
  matches,
  qualifyCount = DEFAULT_QUALIFY_COUNT,
}: {
  teams: TeamInput[]
  matches: StandingMatchInput[]
  qualifyCount?: number
}): PhaseStandings {
  const nameById = new Map(teams.map((team) => [team.id, team.name ?? team.id]))
  const stats = new Map<string, NormalizedStanding>()

  for (const team of teams) {
    ensureStanding(stats, team.id, nameById)
  }

  const derived = matches.map(deriveMatchResult)
  const playoffs: DecisivePlayoff[] = []

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index]
    const result = derived[index]

    if (match.status !== 'finished') continue

    if (result.isPlayoff) {
      if (result.winnerTeamId && result.loserTeamId) {
        playoffs.push({
          winnerTeamId: result.winnerTeamId,
          loserTeamId: result.loserTeamId,
        })
      }
      continue
    }

    const teamA = ensureStanding(stats, match.teamAId, nameById)
    const teamB = ensureStanding(stats, match.teamBId, nameById)

    teamA.points += result.pointsA
    teamB.points += result.pointsB
    teamA.miniGamePoints += result.miniGamePointsA
    teamB.miniGamePoints += result.miniGamePointsB
    teamA.warnings += result.warningsA
    teamB.warnings += result.warningsB
    teamA.matchesPlayed += 1
    teamB.matchesPlayed += 1
  }

  const ranking = rankStandingRows({
    rows: [...stats.values()],
    playoffs,
    qualifyCount,
  })

  return {
    standings: ranking.standings,
    matches: derived,
    cutoff: ranking.cutoff,
    unresolvedTies: ranking.unresolvedTies,
  }
}

/**
 * Ranks already-aggregated team stats with the SPEC tiebreaker order:
 * points, then mini-game points, then fewest warnings. A tie that survives all
 * three is left unresolved and reported in `unresolvedTies`.
 *
 * `computePhaseStandings` uses this after summing a phase's matches. Other
 * features that compare teams from different groups (the knockout runners-up
 * table) pass their own rows so the ordering rules stay in one place.
 */
export function rankStandingRows({
  rows,
  playoffs = [],
  qualifyCount = DEFAULT_QUALIFY_COUNT,
}: {
  rows: StandingStatRow[]
  playoffs?: DecisivePlayoff[]
  qualifyCount?: number
}): {
  standings: TeamStanding[]
  cutoff: StandingsCutoff
  unresolvedTies: UnresolvedTie[]
} {
  const normalized: NormalizedStanding[] = rows.map((row) => ({
    teamId: row.teamId,
    teamName: row.teamName ?? null,
    points: row.points,
    miniGamePoints: row.miniGamePoints,
    warnings: row.warnings,
    matchesPlayed: row.matchesPlayed ?? 0,
  }))

  const sorted = [...normalized].sort(
    (left, right) => compareStats(left, right) || compareStable(left, right),
  )
  const groups = groupTies(sorted)

  const standings: TeamStanding[] = []
  const unresolvedGroups: Array<{
    rank: number
    teamIds: string[]
  }> = []

  let position = 0

  for (const group of groups) {
    const rank = position + 1

    if (group.length === 1) {
      const row = group[0]
      standings.push({
        teamId: row.teamId,
        teamName: row.teamName,
        rank,
        points: row.points,
        miniGamePoints: row.miniGamePoints,
        warnings: row.warnings,
        matchesPlayed: row.matchesPlayed,
        qualifies: false,
        unresolvedTie: false,
        resolvedByPlayoff: false,
        tieGroupId: null,
        tieGroupSize: 1,
      })
      position += 1
      continue
    }

    const playoffOrder = orderByPlayoff(group, playoffs)

    if (playoffOrder) {
      const tieGroupId = `tie-${rank}`
      playoffOrder.forEach((row, index) => {
        standings.push({
          teamId: row.teamId,
          teamName: row.teamName,
          rank: rank + index,
          points: row.points,
          miniGamePoints: row.miniGamePoints,
          warnings: row.warnings,
          matchesPlayed: row.matchesPlayed,
          qualifies: false,
          unresolvedTie: false,
          resolvedByPlayoff: true,
          tieGroupId,
          tieGroupSize: group.length,
        })
      })
    } else {
      const tieGroupId = `tie-${rank}`
      unresolvedGroups.push({
        rank,
        teamIds: group.map((row) => row.teamId),
      })

      for (const row of group) {
        standings.push({
          teamId: row.teamId,
          teamName: row.teamName,
          rank,
          points: row.points,
          miniGamePoints: row.miniGamePoints,
          warnings: row.warnings,
          matchesPlayed: row.matchesPlayed,
          qualifies: false,
          unresolvedTie: true,
          resolvedByPlayoff: false,
          tieGroupId,
          tieGroupSize: group.length,
        })
      }
    }

    position += group.length
  }

  const limit = Math.max(0, Math.floor(qualifyCount))
  const cutoffSize = Math.min(limit, standings.length)

  standings.forEach((row, index) => {
    row.qualifies = index < cutoffSize
  })

  const unresolvedTies: UnresolvedTie[] = unresolvedGroups.map((group) => {
    const positions = standings
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => group.teamIds.includes(row.teamId))
      .map(({ index }) => index)

    return {
      rank: group.rank,
      teamIds: group.teamIds,
      touchesCutoff:
        positions.some((index) => index < cutoffSize) &&
        positions.some((index) => index >= cutoffSize),
    }
  })

  return {
    standings,
    cutoff: {
      position: limit,
      teamIds: standings.slice(0, cutoffSize).map((row) => row.teamId),
      unresolvedTie: unresolvedTies.some((tie) => tie.touchesCutoff),
    },
    unresolvedTies,
  }
}
