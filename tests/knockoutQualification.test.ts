import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BEST_RUNNERS_UP,
  selectKnockoutQualifiers,
  validateGroupPhase,
  type GroupInput,
} from '../src/lib/knockoutQualification.ts'
import type {
  StandingMatchInput,
  StandingRoundOutcome,
} from '../src/lib/standings.ts'

type GameResult = 'a' | 'b' | 'draw'

type GameSpec = {
  result: GameResult
  /** Mini-game points for team A and team B. */
  miniGame?: [number, number]
  /** Warnings for team A and team B. */
  warnings?: [number, number]
}

function roundOutcomes(result: GameResult): StandingRoundOutcome[] {
  if (result === 'a') return ['win_a', 'win_a']
  if (result === 'b') return ['win_b', 'win_b']
  return ['win_a', 'win_b', 'draw']
}

function makeMatch(
  id: string,
  teamAId: string,
  teamBId: string,
  spec: GameSpec,
): StandingMatchInput {
  const miniGame = spec.miniGame ?? [0, 0]
  const warnings = spec.warnings ?? [0, 0]

  return {
    id,
    teamAId,
    teamBId,
    status: 'finished',
    matchType: 'normal',
    roundFormat: 3,
    rounds: roundOutcomes(spec.result).map((outcome, index) => ({
      roundNumber: index + 1,
      outcome,
    })),
    miniGameScores: [
      { teamId: teamAId, points: miniGame[0] },
      { teamId: teamBId, points: miniGame[1] },
    ],
    warnings: [
      ...Array.from({ length: warnings[0] }, () => ({ teamId: teamAId })),
      ...Array.from({ length: warnings[1] }, () => ({ teamId: teamBId })),
    ],
  }
}

/**
 * Three round-robin matches in a group of three. `specs` are the
 * (1 vs 2, 2 vs 3, 1 vs 3) games in that order.
 */
function buildGroup(
  label: string,
  ids: [string, string, string],
  specs: [GameSpec, GameSpec, GameSpec],
): GroupInput {
  return {
    label,
    teams: ids.map((id) => ({ id, name: id })),
    matches: [
      makeMatch(`${label}-1`, ids[0], ids[1], specs[0]),
      makeMatch(`${label}-2`, ids[1], ids[2], specs[1]),
      makeMatch(`${label}-3`, ids[0], ids[2], specs[2]),
    ],
  }
}

/**
 * A group with no ties: ids[0] wins both games, ids[1] beats ids[2]. The
 * runner-up (ids[1]) receives `runnerUpMiniGame` points in the first game, so
 * cross-group tests can order runner-ups by mini-game totals.
 */
function cleanGroup(
  label: string,
  ids: [string, string, string],
  runnerUpMiniGame = 0,
): GroupInput {
  return buildGroup(label, ids, [
    { result: 'a', miniGame: [0, runnerUpMiniGame] },
    { result: 'a' },
    { result: 'a' },
  ])
}

function allCleanGroups(runnerUpMiniGames: Record<string, number>): GroupInput[] {
  return [
    cleanGroup('A', ['A1', 'A2', 'A3'], runnerUpMiniGames.A),
    cleanGroup('B', ['B1', 'B2', 'B3'], runnerUpMiniGames.B),
    cleanGroup('C', ['C1', 'C2', 'C3'], runnerUpMiniGames.C),
    cleanGroup('D', ['D1', 'D2', 'D3'], runnerUpMiniGames.D),
    cleanGroup('E', ['E1', 'E2', 'E3'], runnerUpMiniGames.E),
  ]
}

test('validateGroupPhase accepts five groups of three distinct teams', () => {
  assert.doesNotThrow(() => validateGroupPhase(allCleanGroups({ A: 0, B: 0, C: 0, D: 0, E: 0 })))
})

test('validateGroupPhase rejects a phase that is not five groups', () => {
  const groups = allCleanGroups({ A: 0, B: 0, C: 0, D: 0, E: 0 })
  assert.throws(
    () => validateGroupPhase(groups.slice(0, 4)),
    /Expected 5 groups, got 4/,
  )
})

test('a three-way group tie leaves no winner or runner-up and is flagged', () => {
  const groups: GroupInput[] = [
    buildGroup('A', ['A1', 'A2', 'A3'], [
      { result: 'draw' },
      { result: 'draw' },
      { result: 'draw' },
    ]),
    cleanGroup('B', ['B1', 'B2', 'B3'], 10),
    cleanGroup('C', ['C1', 'C2', 'C3'], 20),
    cleanGroup('D', ['D1', 'D2', 'D3'], 30),
    cleanGroup('E', ['E1', 'E2', 'E3'], 40),
  ]

  const result = selectKnockoutQualifiers(groups)
  const groupA = result.groups.find((group) => group.label === 'A')
  assert.ok(groupA)

  assert.equal(groupA.winner, null)
  assert.equal(groupA.runnerUp, null)
  assert.equal(groupA.winnerUnresolved, true)
  assert.equal(groupA.unresolvedTies.length, 1)
  assert.deepEqual(groupA.unresolvedTies[0].teamIds.slice().sort(), [
    'A1',
    'A2',
    'A3',
  ])
  assert.ok(
    groupA.standings.every((row) => row.rank === 1 && row.unresolvedTie),
  )

  assert.deepEqual(
    result.winners.map((row) => row.groupLabel),
    ['B', 'C', 'D', 'E'],
  )
  assert.deepEqual(result.runnerUps.missingGroups, ['A'])
  assert.ok(
    result.flags.some(
      (flag) =>
        flag.kind === 'group_winner_unresolved' && flag.groupLabel === 'A',
    ),
  )
  assert.ok(result.flags.some((flag) => flag.kind === 'runner_up_missing'))
  assert.equal(result.qualifiers.length, 7)
  assert.equal(result.runnerUpCutoffTie, false)
  assert.equal(result.settled, false)
})

test('a cross-group points tie is broken by mini-game points', () => {
  const result = selectKnockoutQualifiers(
    allCleanGroups({ A: 10, B: 50, C: 30, D: 0, E: 20 }),
  )

  // Every runner-up has 3 points, so only the mini-game total separates them.
  assert.ok(result.runnerUps.rows.every((row) => row.points === 3))
  assert.deepEqual(
    result.runnerUps.rows.map((row) => row.teamId),
    ['B2', 'C2', 'E2', 'A2', 'D2'],
  )
  assert.deepEqual(
    result.runnerUps.rows.map((row) => row.miniGamePoints),
    [50, 30, 20, 10, 0],
  )
  assert.deepEqual(
    result.runnerUps.best.map((row) => row.teamId),
    ['B2', 'C2', 'E2'],
  )

  assert.equal(result.runnerUps.best.length, BEST_RUNNERS_UP)
  assert.equal(result.runnerUpCutoffTie, false)
  assert.equal(result.winners.length, 5)
  assert.equal(result.qualifiers.length, 8)
  assert.deepEqual(
    result.qualifiers
      .filter((team) => team.source === 'best_runner_up')
      .map((team) => team.teamId),
    ['B2', 'C2', 'E2'],
  )
  assert.equal(result.settled, true)
})

test('an unresolved tie across the third/fourth runner-up cutoff is flagged', () => {
  // A2 and B2 are clearly first and second. C2 and D2 are identical after all
  // three tiebreakers, so they straddle the third qualifying place.
  const result = selectKnockoutQualifiers(
    allCleanGroups({ A: 50, B: 40, C: 0, D: 0, E: -10 }),
  )

  assert.equal(result.runnerUpCutoffTie, true)
  assert.equal(result.runnerUps.cutoff.unresolvedTie, true)
  assert.equal(result.runnerUps.cutoff.position, BEST_RUNNERS_UP)

  const cutoffTie = result.runnerUps.unresolvedTies.find(
    (tie) => tie.touchesCutoff,
  )
  assert.ok(cutoffTie)
  assert.deepEqual(cutoffTie.teamIds.slice().sort(), ['C2', 'D2'])

  const flag = result.flags.find(
    (item) => item.kind === 'runner_up_cutoff_unresolved',
  )
  assert.ok(flag)
  assert.deepEqual(flag.teamIds.slice().sort(), ['C2', 'D2'])

  // The module still presents the top three for display, but marks the tied
  // rows as unresolved and refuses to call the phase settled.
  assert.deepEqual(
    result.runnerUps.best.map((row) => row.teamId),
    ['A2', 'B2', 'C2'],
  )
  assert.equal(
    result.runnerUps.rows.find((row) => row.teamId === 'C2')?.unresolvedTie,
    true,
  )
  assert.equal(
    result.runnerUps.rows.find((row) => row.teamId === 'D2')?.unresolvedTie,
    true,
  )
  assert.equal(result.qualifiers.length, 8)
  assert.equal(result.settled, false)
})
