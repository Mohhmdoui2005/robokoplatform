import test from 'node:test'
import assert from 'node:assert/strict'
import {
  QUARTER_FINAL_SLOTS,
  assertKnockoutMatchDecided,
  createEmptyKnockoutBracket,
  deriveKnockoutMatchResult,
  isKnockoutBracketComplete,
  lockKnockoutBracket,
  resolveKnockoutBracket,
  setQuarterFinalSlot,
  type KnockoutBracket,
  type KnockoutMatchInput,
  type KnockoutRoundInput,
  type KnockoutRoundOutcome,
} from '../src/lib/knockout.ts'

const TEAM_IDS = [
  'alpha',
  'bravo',
  'charlie',
  'delta',
  'echo',
  'foxtrot',
  'golf',
  'hotel',
] as const

function rounds(...outcomes: KnockoutRoundOutcome[]): KnockoutRoundInput[] {
  return outcomes.map((outcome, index) => ({
    roundNumber: index + 1,
    outcome,
  }))
}

function suddenDeath(
  roundNumber: number,
  outcome: KnockoutRoundOutcome,
): KnockoutRoundInput {
  return { roundNumber, outcome, isSuddenDeath: true }
}

function match(
  id: KnockoutMatchInput['id'],
  teamAId: string,
  teamBId: string,
  matchRounds: KnockoutRoundInput[],
  miniGame: [number, number] = [0, 0],
  status: KnockoutMatchInput['status'] = 'finished',
): KnockoutMatchInput {
  return {
    id,
    teamAId,
    teamBId,
    status,
    rounds: matchRounds,
    miniGameScores: [
      { teamId: teamAId, points: miniGame[0] },
      { teamId: teamBId, points: miniGame[1] },
    ],
  }
}

function addMatch(
  bracket: KnockoutBracket,
  nextMatch: KnockoutMatchInput,
): KnockoutBracket {
  return {
    ...bracket,
    matches: {
      ...bracket.matches,
      [nextMatch.id]: nextMatch,
    },
  }
}

/** A full bracket in slot order, then locked. */
function lockedBracket(): KnockoutBracket {
  let bracket = createEmptyKnockoutBracket()

  QUARTER_FINAL_SLOTS.forEach((slot, index) => {
    bracket = setQuarterFinalSlot(bracket, slot, TEAM_IDS[index], {
      actorLabel: 'Admin',
      at: `2026-12-01T09:00:0${index}Z`,
    })
  })

  return lockKnockoutBracket(bracket, {
    actorLabel: 'Admin',
    at: '2026-12-01T10:00:00Z',
  })
}

test('an upset quarter-final winner fills the semi-final slot', () => {
  let bracket = lockedBracket()

  // bravo is the underdog in QF1 and wins both rounds.
  bracket = addMatch(
    bracket,
    match('QF1', 'alpha', 'bravo', rounds('win_b', 'win_b')),
  )
  bracket = addMatch(
    bracket,
    match('QF2', 'charlie', 'delta', rounds('win_a', 'win_a')),
  )

  const resolved = resolveKnockoutBracket(bracket)

  assert.equal(resolved.matches.QF1.winnerTeamId, 'bravo')
  assert.equal(resolved.matches.QF1.result?.roundsPlayed, 2)
  assert.equal(resolved.matches.QF1.result?.earlyStopped, true)
  assert.equal(resolved.matches.SF1.teamAId, 'bravo')
  assert.equal(resolved.matches.SF1.teamBId, 'charlie')
  assert.equal(resolved.matches.SF1.sourceA, 'winner')
  assert.equal(resolved.matches.SF1.sourceB, 'winner')
  assert.deepEqual(resolved.matches.SF1.waitingOn, [])
})

test('the final fills from both semi-final winners', () => {
  let bracket = lockedBracket()

  bracket = addMatch(
    bracket,
    match('QF1', 'alpha', 'bravo', rounds('win_b', 'win_b')),
  )
  bracket = addMatch(
    bracket,
    match('QF2', 'charlie', 'delta', rounds('win_a', 'win_a')),
  )
  bracket = addMatch(
    bracket,
    match('QF3', 'echo', 'foxtrot', rounds('win_a', 'win_a')),
  )
  bracket = addMatch(
    bracket,
    match('QF4', 'golf', 'hotel', rounds('win_b', 'win_b')),
  )

  bracket = addMatch(
    bracket,
    match('SF1', 'bravo', 'charlie', rounds('win_a', 'win_a')),
  )
  bracket = addMatch(
    bracket,
    match('SF2', 'echo', 'hotel', rounds('win_b', 'win_b')),
  )

  const beforeFinal = resolveKnockoutBracket(bracket)
  assert.equal(beforeFinal.matches.F.teamAId, 'bravo')
  assert.equal(beforeFinal.matches.F.teamBId, 'hotel')
  assert.equal(beforeFinal.matches.F.sourceA, 'winner')
  assert.equal(beforeFinal.matches.F.sourceB, 'winner')

  bracket = addMatch(
    bracket,
    match(
      'F',
      'bravo',
      'hotel',
      rounds('win_a', 'win_a', 'win_a'),
    ),
  )

  const resolved = resolveKnockoutBracket(bracket)
  assert.equal(resolved.matches.F.winnerTeamId, 'bravo')
  assert.equal(resolved.championTeamId, 'bravo')
})

test('the admin can replace a team until the bracket is locked, and each change is audited', () => {
  let bracket = createEmptyKnockoutBracket()

  bracket = setQuarterFinalSlot(bracket, 'QF1A', 'alpha', {
    actorLabel: 'Admin Ana',
    at: '2026-12-01T09:00:00Z',
  })
  bracket = setQuarterFinalSlot(bracket, 'QF1A', 'bravo', {
    actorLabel: 'Admin Ana',
    at: '2026-12-01T09:01:00Z',
  })

  assert.equal(bracket.slots.QF1A, 'bravo')
  assert.equal(bracket.audit.length, 2)

  const change = bracket.audit[1]
  assert.ok(change)
  assert.equal(change.action, 'slot_changed')
  if (change.action !== 'slot_changed') return

  assert.equal(change.slot, 'QF1A')
  assert.equal(change.fromTeamId, 'alpha')
  assert.equal(change.toTeamId, 'bravo')
  assert.equal(change.actorLabel, 'Admin Ana')

  const remainingTeams = TEAM_IDS.filter((teamId) => teamId !== 'bravo')
  const remainingSlots = QUARTER_FINAL_SLOTS.filter((slot) => slot !== 'QF1A')

  for (const [index, slot] of remainingSlots.entries()) {
    bracket = setQuarterFinalSlot(bracket, slot, remainingTeams[index])
  }

  assert.equal(isKnockoutBracketComplete(bracket), true)
  bracket = lockKnockoutBracket(bracket)

  assert.equal(
    bracket.audit.some((entry) => entry.action === 'bracket_locked'),
    true,
  )

  assert.throws(
    () => setQuarterFinalSlot(bracket, 'QF1A', 'alpha'),
    /KNOCKOUT_LOCKED/,
  )
})

test('tied rounds are decided by the mini-game', () => {
  const result = deriveKnockoutMatchResult(
    match(
      'QF1',
      'alpha',
      'bravo',
      rounds('win_a', 'win_b', 'draw'),
      [12, 8],
    ),
  )

  assert.equal(result.roundsA, 1)
  assert.equal(result.roundsB, 1)
  assert.equal(result.roundsPlayed, 3)
  assert.equal(result.earlyStopped, false)
  assert.equal(result.requiresMiniGame, true)
  assert.equal(result.requiresSuddenDeath, false)
  assert.equal(result.reason, 'mini_game')
  assert.equal(result.winnerTeamId, 'alpha')
  assert.equal(result.decided, true)
})

test('a tied mini-game is decided by a sudden-death round', () => {
  const result = deriveKnockoutMatchResult(
    match(
      'QF1',
      'alpha',
      'bravo',
      rounds('win_a', 'win_b', 'draw').concat([suddenDeath(4, 'win_b')]),
      [10, 10],
    ),
  )

  assert.equal(result.roundsA, 1)
  assert.equal(result.roundsB, 1)
  assert.equal(result.miniGamePointsA, 10)
  assert.equal(result.miniGamePointsB, 10)
  assert.equal(result.requiresSuddenDeath, true)
  assert.equal(result.suddenDeathRoundNumber, 4)
  assert.equal(result.reason, 'sudden_death')
  assert.equal(result.winnerTeamId, 'bravo')
  assert.equal(result.decided, true)
})

test('the final stops once one team has three round wins', () => {
  const result = deriveKnockoutMatchResult(
    match(
      'F',
      'alpha',
      'bravo',
      rounds('win_a', 'win_a', 'win_a', 'win_b', 'win_b'),
    ),
  )

  assert.equal(result.format, 5)
  assert.equal(result.roundsA, 3)
  assert.equal(result.roundsB, 0)
  assert.equal(result.roundsPlayed, 3)
  assert.equal(result.ignoredRounds, 2)
  assert.equal(result.earlyStopped, true)
  assert.equal(result.reason, 'rounds')
  assert.equal(result.winnerTeamId, 'alpha')
  assert.equal(result.decided, true)
})

test('an undecided knockout match is rejected', () => {
  const undecided = match(
    'QF1',
    'alpha',
    'bravo',
    rounds('win_a', 'win_b', 'draw'),
    [5, 5],
  )

  const derived = deriveKnockoutMatchResult(undecided)
  assert.equal(derived.decided, false)
  assert.equal(derived.requiresSuddenDeath, true)
  assert.match(derived.rejection ?? '', /sudden-death/i)

  assert.throws(
    () => assertKnockoutMatchDecided(undecided),
    /KNOCKOUT_UNDECIDED/,
  )
})
