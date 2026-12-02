/**
 * Pure knockout qualification.
 *
 * No React, no Supabase, no I/O. Given the raw group-phase teams and matches it:
 *
 *   1. ranks each group A–E with the shared standings module;
 *   2. takes the clear runner-up from each group and ranks those five teams
 *      across groups with the same tiebreakers;
 *   3. selects the five group winners plus the three best runners-up.
 *
 * Every selection that cannot be made from the raw results is left out and
 * reported as a flag, so the admin can resolve it with a playoff. Nothing is
 * stored and nothing is decided automatically.
 */

import {
  computePhaseStandings,
  rankStandingRows,
  type StandingMatchInput,
  type StandingsCutoff,
  type TeamInput,
  type TeamStanding,
  type UnresolvedTie,
} from './standings.ts'

export const GROUP_LABELS = ['A', 'B', 'C', 'D', 'E'] as const
export type GroupLabel = (typeof GROUP_LABELS)[number]

export const GROUP_COUNT = GROUP_LABELS.length
export const TEAMS_PER_GROUP = 3
export const BEST_RUNNERS_UP = 3

export type GroupInput = {
  /** Normally A–E; validation rejects anything else. */
  label: string
  teams: TeamInput[]
  matches: StandingMatchInput[]
}

/** A team plus the group label needed once rows from several groups mix. */
export type RankedTeam = TeamStanding & { groupLabel: string }

export type GroupRanking = {
  label: string
  standings: TeamStanding[]
  /** The sole first-place team, or null while the top is tied. */
  winner: TeamStanding | null
  /** The sole second-place team, or null while second place is tied. */
  runnerUp: TeamStanding | null
  winnerUnresolved: boolean
  runnerUpUnresolved: boolean
  unresolvedTies: UnresolvedTie[]
  pendingMatches: number
}

export type RunnerUpTable = {
  /** All selectable runner-ups, ranked across groups by the SPEC tiebreakers. */
  rows: RankedTeam[]
  /** The top three, i.e. the runners-up that advance. */
  best: RankedTeam[]
  /** Cutoff metadata: position 3 and any tie that straddles it. */
  cutoff: StandingsCutoff
  unresolvedTies: UnresolvedTie[]
  /** Groups with no clear runner-up, so their slot is absent from the table. */
  missingGroups: string[]
}

export type QualificationFlagKind =
  | 'pending_matches'
  | 'group_winner_unresolved'
  | 'group_runner_up_unresolved'
  | 'runner_up_missing'
  | 'runner_up_pool_short'
  | 'runner_up_cutoff_unresolved'

export type QualificationFlag = {
  kind: QualificationFlagKind
  message: string
  teamIds: string[]
  groupLabel?: string
}

export type QualifiedTeam = RankedTeam & {
  source: 'group_winner' | 'best_runner_up'
}

export type KnockoutQualification = {
  groups: GroupRanking[]
  winners: RankedTeam[]
  runnerUps: RunnerUpTable
  /** Winners first, then runners-up, with the source recorded per row. */
  qualifiers: QualifiedTeam[]
  flags: QualificationFlag[]
  /** True only when eight teams were selected without any ambiguity. */
  settled: boolean
  /** Convenience mirror of `runnerUps.cutoff.unresolvedTie`. */
  runnerUpCutoffTie: boolean
}

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

/**
 * Checks that the input is a complete five-group phase A–E of three distinct
 * teams each, and that every match belongs to its group.
 */
export function validateGroupPhase(groups: GroupInput[]): void {
  if (groups.length !== GROUP_COUNT) {
    throw new Error(`Expected ${GROUP_COUNT} groups, got ${groups.length}`)
  }

  const seenLabels = new Set<string>()
  const seenTeams = new Set<string>()

  for (const group of groups) {
    if (!(GROUP_LABELS as readonly string[]).includes(group.label)) {
      throw new Error(`Invalid group label "${group.label}"`)
    }
    if (seenLabels.has(group.label)) {
      throw new Error(`Duplicate group label "${group.label}"`)
    }
    seenLabels.add(group.label)

    if (group.teams.length !== TEAMS_PER_GROUP) {
      throw new Error(
        `Group ${group.label} must have ${TEAMS_PER_GROUP} teams, got ${group.teams.length}`,
      )
    }

    const groupTeamIds = new Set(group.teams.map((team) => team.id))
    if (groupTeamIds.size !== TEAMS_PER_GROUP) {
      throw new Error(`Group ${group.label} must have ${TEAMS_PER_GROUP} distinct teams`)
    }

    for (const teamId of groupTeamIds) {
      if (seenTeams.has(teamId)) {
        throw new Error(`Team ${teamId} appears in more than one group`)
      }
      seenTeams.add(teamId)
    }

    for (const match of group.matches) {
      if (!groupTeamIds.has(match.teamAId) || !groupTeamIds.has(match.teamBId)) {
        throw new Error(
          `Match ${match.id} in group ${group.label} references a team outside the group`,
        )
      }
    }
  }

  for (const label of GROUP_LABELS) {
    if (!seenLabels.has(label)) {
      throw new Error(`Missing group ${label}`)
    }
  }
}

/** Ranks one group and identifies its clear winner and runner-up, if any. */
export function rankGroup(group: GroupInput): GroupRanking {
  const result = computePhaseStandings({
    teams: group.teams,
    matches: group.matches,
    qualifyCount: 1,
  })

  const rankOne = result.standings.filter((row) => row.rank === 1)
  const rankTwo = result.standings.filter((row) => row.rank === 2)
  const winner = rankOne.length === 1 ? rankOne[0] : null

  return {
    label: group.label,
    standings: result.standings,
    winner,
    runnerUp: winner && rankTwo.length === 1 ? rankTwo[0] : null,
    winnerUnresolved: rankOne.length > 1,
    runnerUpUnresolved: rankTwo.length > 1,
    unresolvedTies: result.unresolvedTies,
    pendingMatches: group.matches.filter((match) => match.status !== 'finished')
      .length,
  }
}

/**
 * Builds the cross-group runners-up table.
 *
 * Only groups with a clear runner-up contribute a row. The rows are ranked with
 * `rankStandingRows`, so points, mini-game points, and warnings are applied
 * exactly as they are inside a group, and a tie that survives all three is
 * reported rather than broken arbitrarily.
 */
export function buildRunnerUpTable(groups: GroupRanking[]): RunnerUpTable {
  const rows: RankedTeam[] = []
  const missingGroups: string[] = []

  for (const group of groups) {
    if (group.runnerUp) {
      rows.push({ ...group.runnerUp, groupLabel: group.label })
    } else {
      missingGroups.push(group.label)
    }
  }

  const ranking = rankStandingRows({ rows, qualifyCount: BEST_RUNNERS_UP })
  const groupByTeam = new Map(rows.map((row) => [row.teamId, row.groupLabel]))
  const ranked = ranking.standings.map((row) => ({
    ...row,
    groupLabel: groupByTeam.get(row.teamId) as string,
  }))

  return {
    rows: ranked,
    best: ranked.filter((row) => row.qualifies),
    cutoff: ranking.cutoff,
    unresolvedTies: ranking.unresolvedTies,
    missingGroups,
  }
}

/** Ranks the groups, builds the runners-up table, and selects the last eight. */
export function selectKnockoutQualifiers(
  groups: GroupInput[],
): KnockoutQualification {
  validateGroupPhase(groups)

  const rankedGroups = groups.map(rankGroup)
  const winners: RankedTeam[] = []
  const flags: QualificationFlag[] = []

  for (const group of rankedGroups) {
    if (group.pendingMatches > 0) {
      flags.push({
        kind: 'pending_matches',
        groupLabel: group.label,
        teamIds: group.standings.map((row) => row.teamId),
        message: `Group ${group.label} has ${plural(
          group.pendingMatches,
          'unfinished match',
          'unfinished matches',
        )}. Its ranking is provisional.`,
      })
    }

    if (group.winnerUnresolved) {
      const tied = group.standings
        .filter((row) => row.rank === 1)
        .map((row) => row.teamId)
      flags.push({
        kind: 'group_winner_unresolved',
        groupLabel: group.label,
        teamIds: tied,
        message: `Group ${group.label} has an unresolved tie for first place; no single winner can be selected.`,
      })
    } else if (group.winner) {
      winners.push({ ...group.winner, groupLabel: group.label })
    }

    if (group.runnerUpUnresolved) {
      const tied = group.standings
        .filter((row) => row.rank === 2)
        .map((row) => row.teamId)
      flags.push({
        kind: 'group_runner_up_unresolved',
        groupLabel: group.label,
        teamIds: tied,
        message: `Group ${group.label} has an unresolved tie for second place; no runner-up can be selected.`,
      })
    }
  }

  const runnerUps = buildRunnerUpTable(rankedGroups)

  if (runnerUps.missingGroups.length > 0) {
    const names = runnerUps.missingGroups.join(', ')
    flags.push({
      kind: 'runner_up_missing',
      teamIds: [],
      message:
        runnerUps.missingGroups.length === 1
          ? `Group ${names} has no selectable runner-up, so the best-3 pool is incomplete.`
          : `Groups ${names} have no selectable runner-up, so the best-3 pool is incomplete.`,
    })
  }

  if (runnerUps.rows.length < BEST_RUNNERS_UP) {
    flags.push({
      kind: 'runner_up_pool_short',
      teamIds: runnerUps.rows.map((row) => row.teamId),
      message: `Only ${plural(
        runnerUps.rows.length,
        'runner-up',
      )} can be ranked; ${BEST_RUNNERS_UP} are needed.`,
    })
  }

  if (runnerUps.cutoff.unresolvedTie) {
    const cutoffTie = runnerUps.unresolvedTies.find((tie) => tie.touchesCutoff)
    flags.push({
      kind: 'runner_up_cutoff_unresolved',
      teamIds: cutoffTie?.teamIds ?? [],
      message: `An unresolved tie covers the ${BEST_RUNNERS_UP}rd and ${
        BEST_RUNNERS_UP + 1
      }th best runners-up. Resolve it with a playoff before pairing the knockout.`,
    })
  }

  const qualifiers: QualifiedTeam[] = [
    ...winners.map((row) => ({ ...row, source: 'group_winner' as const })),
    ...runnerUps.best.map((row) => ({
      ...row,
      source: 'best_runner_up' as const,
    })),
  ]

  return {
    groups: rankedGroups,
    winners,
    runnerUps,
    qualifiers,
    flags,
    settled:
      flags.length === 0 &&
      winners.length === GROUP_COUNT &&
      runnerUps.best.length === BEST_RUNNERS_UP,
    runnerUpCutoffTie: runnerUps.cutoff.unresolvedTie,
  }
}
