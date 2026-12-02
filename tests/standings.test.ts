import test from 'node:test'
import assert from 'node:assert/strict'
import { computePhaseStandings, deriveMatchResult } from '../src/lib/standings.ts'
import type {
  PhaseStandings,
  StandingMatchInput,
  StandingRoundOutcome,
  TeamInput,
} from '../src/lib/standings.ts'

type MatchOptions = Partial<StandingMatchInput> &
  Pick<StandingMatchInput, 'id' | 'teamAId' | 'teamBId'>

function match(options: MatchOptions): StandingMatchInput {
  return {
    status: 'finished',
    matchType: 'normal',
    roundFormat: 3,
    rounds: [],
    miniGameScores: [],
    warnings: [],
    ...options,
  }
}

function makeTeams(ids: string[]): TeamInput[] {
  return ids.map((id) => ({ id, name: id }))
}

function rounds(...outcomes: StandingRoundOutcome[]) {
  return outcomes.map((outcome, index) => ({
    roundNumber: index + 1,
    outcome,
  }))
}

function order(result: PhaseStandings): string[] {
  return result.standings.map((row) => row.teamId)
}

function standing(result: PhaseStandings, teamId: string) {
  const row = result.standings.find((item) => item.teamId === teamId)
  assert.ok(row, `expected a standing for ${teamId}`)
  return row
}

test('normal ranking follows total points', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B', 'C']),
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_a'),
      }),
      match({
        id: 'm2',
        teamAId: 'B',
        teamBId: 'C',
        rounds: rounds('win_a', 'win_a'),
      }),
      match({
        id: 'm3',
        teamAId: 'A',
        teamBId: 'C',
        rounds: rounds('win_a', 'win_b', 'win_a'),
      }),
    ],
  })

  assert.deepEqual(order(result), ['A', 'B', 'C'])
  assert.equal(standing(result, 'A').points, 6)
  assert.equal(standing(result, 'B').points, 3)
  assert.equal(standing(result, 'C').points, 0)
  assert.deepEqual(
    result.standings.map((row) => row.rank),
    [1, 2, 3],
  )
})

test('two-way tie is marked unresolved when nothing separates the teams', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B']),
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_b', 'draw'),
      }),
    ],
  })

  assert.deepEqual(order(result), ['A', 'B'])
  assert.equal(standing(result, 'A').points, 1)
  assert.equal(standing(result, 'B').points, 1)
  assert.equal(standing(result, 'A').rank, 1)
  assert.equal(standing(result, 'B').rank, 1)
  assert.equal(standing(result, 'A').unresolvedTie, true)
  assert.equal(standing(result, 'B').unresolvedTie, true)
  assert.equal(result.unresolvedTies.length, 1)
  assert.deepEqual(result.unresolvedTies[0].teamIds, ['A', 'B'])
})

test('three-way tie is marked unresolved as one group', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B', 'C']),
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('draw', 'draw', 'draw'),
      }),
      match({
        id: 'm2',
        teamAId: 'B',
        teamBId: 'C',
        rounds: rounds('draw', 'draw', 'draw'),
      }),
      match({
        id: 'm3',
        teamAId: 'A',
        teamBId: 'C',
        rounds: rounds('draw', 'draw', 'draw'),
      }),
    ],
  })

  assert.equal(result.standings.length, 3)
  assert.deepEqual(
    result.standings.map((row) => row.rank),
    [1, 1, 1],
  )
  assert.equal(result.standings.every((row) => row.unresolvedTie), true)
  assert.equal(result.unresolvedTies.length, 1)
  assert.equal(result.unresolvedTies[0].teamIds.length, 3)
})

test('mini-game points break a tie, including negative totals', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B']),
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_b', 'draw'),
        miniGameScores: [
          { teamId: 'A', points: -2 },
          { teamId: 'B', points: -5 },
        ],
      }),
    ],
  })

  assert.deepEqual(order(result), ['A', 'B'])
  assert.equal(standing(result, 'A').miniGamePoints, -2)
  assert.equal(standing(result, 'B').miniGamePoints, -5)
  assert.equal(standing(result, 'A').rank, 1)
  assert.equal(standing(result, 'B').rank, 2)
  assert.equal(result.unresolvedTies.length, 0)
})

test('fewer warnings break a tie', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B']),
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_b', 'draw'),
        warnings: [{ teamId: 'B' }],
      }),
    ],
  })

  assert.deepEqual(order(result), ['A', 'B'])
  assert.equal(standing(result, 'A').warnings, 0)
  assert.equal(standing(result, 'B').warnings, 1)
  assert.equal(standing(result, 'A').rank, 1)
  assert.equal(standing(result, 'B').rank, 2)
  assert.equal(result.unresolvedTies.length, 0)
})

test('an unresolved tie stays unresolved without a playoff', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B']),
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_b', 'draw'),
      }),
    ],
  })

  const tie = result.unresolvedTies[0]
  assert.ok(tie)
  assert.equal(tie.touchesCutoff, false)
  assert.equal(standing(result, 'A').tieGroupId, standing(result, 'B').tieGroupId)
  assert.equal(standing(result, 'A').tieGroupSize, 2)
  assert.equal(standing(result, 'A').resolvedByPlayoff, false)
})

test('a playoff orders only the tied teams and adds no points', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B']),
    matches: [
      match({
        id: 'phase',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_b', 'draw'),
      }),
      match({
        id: 'playoff',
        teamAId: 'A',
        teamBId: 'B',
        matchType: 'playoff',
        rounds: rounds('win_a', 'win_a'),
        miniGameScores: [
          { teamId: 'A', points: 99 },
          { teamId: 'B', points: 0 },
        ],
        warnings: [{ teamId: 'A' }],
      }),
    ],
  })

  assert.deepEqual(order(result), ['A', 'B'])
  assert.equal(standing(result, 'A').points, 1)
  assert.equal(standing(result, 'B').points, 1)
  assert.equal(standing(result, 'A').miniGamePoints, 0)
  assert.equal(standing(result, 'A').warnings, 0)
  assert.equal(standing(result, 'A').rank, 1)
  assert.equal(standing(result, 'B').rank, 2)
  assert.equal(standing(result, 'A').resolvedByPlayoff, true)
  assert.equal(standing(result, 'B').resolvedByPlayoff, true)
  assert.equal(result.unresolvedTies.length, 0)
})

test('2-0 in a three-round match stops early with no third round', () => {
  const result = deriveMatchResult(
    match({
      id: 'm1',
      teamAId: 'A',
      teamBId: 'B',
      rounds: rounds('win_a', 'win_a'),
    }),
  )

  assert.equal(result.kind, 'win_a')
  assert.equal(result.winnerTeamId, 'A')
  assert.equal(result.roundsA, 2)
  assert.equal(result.roundsB, 0)
  assert.equal(result.roundsPlayed, 2)
  assert.equal(result.ignoredRounds, 0)
  assert.equal(result.earlyStopped, true)
  assert.equal(result.pointsA, 3)
  assert.equal(result.pointsB, 0)
})

test('1-1-1 with one drawn round is a match draw', () => {
  const result = deriveMatchResult(
    match({
      id: 'm1',
      teamAId: 'A',
      teamBId: 'B',
      rounds: rounds('win_a', 'win_b', 'draw'),
    }),
  )

  assert.equal(result.kind, 'draw')
  assert.equal(result.isDraw, true)
  assert.equal(result.winnerTeamId, null)
  assert.equal(result.roundsA, 1)
  assert.equal(result.roundsB, 1)
  assert.equal(result.drawnRounds, 1)
  assert.equal(result.roundsPlayed, 3)
  assert.equal(result.earlyStopped, false)
  assert.equal(result.pointsA, 1)
  assert.equal(result.pointsB, 1)
})

test('1-1 with a drawn round stays a draw regardless of round order', () => {
  const result = deriveMatchResult(
    match({
      id: 'm1',
      teamAId: 'A',
      teamBId: 'B',
      rounds: rounds('win_a', 'draw', 'win_b'),
    }),
  )

  assert.equal(result.kind, 'draw')
  assert.equal(result.roundsA, 1)
  assert.equal(result.roundsB, 1)
  assert.equal(result.drawnRounds, 1)
  assert.equal(result.earlyStopped, false)
  assert.equal(result.pointsA, 1)
  assert.equal(result.pointsB, 1)
})

test('both-lose gives zero points to both teams and no winner', () => {
  const result = deriveMatchResult(
    match({
      id: 'm1',
      teamAId: 'A',
      teamBId: 'B',
      specialOutcome: 'both_lose',
      rounds: rounds('draw', 'draw', 'draw'),
    }),
  )

  assert.equal(result.kind, 'both_lose')
  assert.equal(result.winnerTeamId, null)
  assert.equal(result.loserTeamId, null)
  assert.equal(result.isDraw, false)
  assert.equal(result.pointsA, 0)
  assert.equal(result.pointsB, 0)
})

test('no-show gives the present team three points and no mini-game points', () => {
  const result = deriveMatchResult(
    match({
      id: 'm1',
      teamAId: 'A',
      teamBId: 'B',
      specialOutcome: 'no_show',
      specialOutcomeTeamId: 'A',
      miniGameScores: [
        { teamId: 'A', points: 5 },
        { teamId: 'B', points: 7 },
      ],
    }),
  )

  assert.equal(result.kind, 'no_show')
  assert.equal(result.winnerTeamId, 'B')
  assert.equal(result.loserTeamId, 'A')
  assert.equal(result.pointsA, 0)
  assert.equal(result.pointsB, 3)
  assert.equal(result.miniGamePointsA, 0)
  assert.equal(result.miniGamePointsB, 0)
})

test('disqualification uses the admin awarded points', () => {
  const result = deriveMatchResult(
    match({
      id: 'm1',
      teamAId: 'A',
      teamBId: 'B',
      specialOutcome: 'disqualification',
      specialOutcomeTeamId: 'B',
      awardedPointsA: 3,
      awardedPointsB: 0,
      miniGameScores: [
        { teamId: 'A', points: 2 },
        { teamId: 'B', points: -1 },
      ],
    }),
  )

  assert.equal(result.kind, 'disqualification')
  assert.equal(result.winnerTeamId, 'A')
  assert.equal(result.loserTeamId, 'B')
  assert.equal(result.pointsA, 3)
  assert.equal(result.pointsB, 0)
  assert.equal(result.miniGamePointsA, 2)
  assert.equal(result.miniGamePointsB, -1)
})

test('a corrected round changes the ranking', () => {
  const teams = makeTeams(['A', 'B'])

  const before = computePhaseStandings({
    teams,
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_b', 'win_a'),
      }),
    ],
  })

  assert.deepEqual(order(before), ['A', 'B'])
  assert.equal(standing(before, 'A').points, 3)
  assert.equal(standing(before, 'B').points, 0)

  const after = computePhaseStandings({
    teams,
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_b', 'win_b'),
      }),
    ],
  })

  assert.deepEqual(order(after), ['B', 'A'])
  assert.equal(standing(after, 'A').points, 0)
  assert.equal(standing(after, 'B').points, 3)
})

test('teams with no matches still appear with zero totals', () => {
  const result = computePhaseStandings({
    teams: makeTeams(['A', 'B', 'C']),
    matches: [
      match({
        id: 'm1',
        teamAId: 'A',
        teamBId: 'B',
        rounds: rounds('win_a', 'win_a'),
        miniGameScores: [
          { teamId: 'A', points: 10 },
          { teamId: 'B', points: 5 },
        ],
      }),
    ],
  })

  const idle = standing(result, 'C')
  assert.equal(idle.points, 0)
  assert.equal(idle.miniGamePoints, 0)
  assert.equal(idle.warnings, 0)
  assert.equal(idle.matchesPlayed, 0)
  assert.equal(idle.rank, 3)
})

test('the top-15 cutoff includes the 15th team and excludes the 16th', () => {
  const teams = makeTeams([
    'W0', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7',
    'L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7',
  ])

  const matches = Array.from({ length: 8 }, (_, index) =>
    match({
      id: `m${index}`,
      teamAId: `W${index}`,
      teamBId: `L${index}`,
      rounds: rounds('win_a', 'win_a'),
      miniGameScores: [
        { teamId: `W${index}`, points: 100 + index },
        { teamId: `L${index}`, points: 1 + index },
      ],
    }),
  )

  const result = computePhaseStandings({ teams, matches })

  assert.equal(result.standings.length, 16)
  assert.deepEqual(
    result.standings.map((row) => row.rank),
    Array.from({ length: 16 }, (_, index) => index + 1),
  )
  assert.equal(result.cutoff.position, 15)
  assert.equal(result.cutoff.teamIds.length, 15)
  assert.equal(result.cutoff.unresolvedTie, false)
  assert.equal(standing(result, 'L1').rank, 15)
  assert.equal(standing(result, 'L0').rank, 16)
  assert.equal(standing(result, 'L1').qualifies, true)
  assert.equal(standing(result, 'L0').qualifies, false)
  assert.equal(result.cutoff.teamIds.includes('L1'), true)
  assert.equal(result.cutoff.teamIds.includes('L0'), false)
})

test('an unresolved tie across the cutoff is flagged', () => {
  const teams = makeTeams([
    'W0', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6',
    'L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6',
    'N1', 'N2',
  ])

  const matches = Array.from({ length: 7 }, (_, index) =>
    match({
      id: `m${index}`,
      teamAId: `W${index}`,
      teamBId: `L${index}`,
      rounds: rounds('win_a', 'win_a'),
      miniGameScores: [
        { teamId: `W${index}`, points: 100 + index },
        { teamId: `L${index}`, points: 1 + index },
      ],
    }),
  )

  const result = computePhaseStandings({ teams, matches })

  assert.equal(result.standings.length, 16)
  assert.equal(standing(result, 'N1').rank, 15)
  assert.equal(standing(result, 'N2').rank, 15)
  assert.equal(standing(result, 'N1').unresolvedTie, true)
  assert.equal(standing(result, 'N2').unresolvedTie, true)
  assert.equal(result.unresolvedTies.length, 1)
  assert.equal(result.unresolvedTies[0].touchesCutoff, true)
  assert.equal(result.cutoff.unresolvedTie, true)
  assert.equal(result.cutoff.teamIds.length, 15)
  assert.equal(standing(result, 'N1').qualifies, true)
  assert.equal(standing(result, 'N2').qualifies, false)
})

test('3-of-5 early stop ignores rounds recorded after the match was decided', () => {
  const result = deriveMatchResult(
    match({
      id: 'm1',
      teamAId: 'A',
      teamBId: 'B',
      roundFormat: 5,
      rounds: rounds('win_a', 'win_a', 'win_a', 'win_b', 'draw'),
    }),
  )

  assert.equal(result.kind, 'win_a')
  assert.equal(result.roundsA, 3)
  assert.equal(result.roundsB, 0)
  assert.equal(result.roundsPlayed, 3)
  assert.equal(result.ignoredRounds, 2)
  assert.equal(result.earlyStopped, true)
  assert.equal(result.pointsA, 3)
  assert.equal(result.pointsB, 0)
})
