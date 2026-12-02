/**
 * Pure knockout bracket logic.
 *
 * No React, no Supabase, no I/O. The module owns three things:
 *
 *   1. the eight quarter-final slots the admin fills by hand, and the rule
 *      that they can be changed only until the bracket is locked;
 *   2. automatic advancement: semi-final and final participants are the
 *      winners of the previous round, never hand-entered;
 *   3. match resolution: 3 rounds for a quarter-final or semi-final, 5 for
 *      the final, with the early-stop rule. Tied rounds are decided by the
 *      mini-game; a tied mini-game requires sudden-death rounds until one
 *      team wins.
 *
 * A knockout match can never finish undecided. `assertKnockoutMatchDecided`
 * is the guard the write path uses before marking a match finished.
 */

export const KNOCKOUT_TEAM_COUNT = 8
export const QUARTER_FINAL_COUNT = 4
export const SEMI_FINAL_COUNT = 2

export const QUARTER_FINAL_SLOTS = [
  'QF1A',
  'QF1B',
  'QF2A',
  'QF2B',
  'QF3A',
  'QF3B',
  'QF4A',
  'QF4B',
] as const

export type QuarterFinalSlot = (typeof QUARTER_FINAL_SLOTS)[number]

export const KNOCKOUT_MATCH_IDS = [
  'QF1',
  'QF2',
  'QF3',
  'QF4',
  'SF1',
  'SF2',
  'F',
] as const

export type KnockoutMatchId = (typeof KNOCKOUT_MATCH_IDS)[number]
export type KnockoutStage = 'quarter_final' | 'semi_final' | 'final'
export type KnockoutRoundFormat = 3 | 5
export type KnockoutMatchStatus =
  | 'scheduled'
  | 'called'
  | 'in_progress'
  | 'finished'
export type KnockoutRoundOutcome = 'win_a' | 'win_b' | 'draw'
export type KnockoutSpecialOutcome =
  | 'no_show'
  | 'both_lose'
  | 'disqualification'

export type KnockoutRoundInput = {
  roundNumber: number
  outcome: KnockoutRoundOutcome
  isSuddenDeath?: boolean
  reason?: string | null
}

export type KnockoutMiniGameInput = {
  teamId: string
  points: number
}

export type KnockoutMatchInput = {
  id: KnockoutMatchId
  teamAId: string | null
  teamBId: string | null
  status?: KnockoutMatchStatus
  rounds?: KnockoutRoundInput[]
  miniGameScores?: KnockoutMiniGameInput[]
  specialOutcome?: KnockoutSpecialOutcome | null
  specialOutcomeTeamId?: string | null
  awardedPointsA?: number | null
  awardedPointsB?: number | null
}

export type KnockoutDecisionReason =
  | 'rounds'
  | 'mini_game'
  | 'sudden_death'
  | 'no_show'
  | 'disqualification'

export type KnockoutMatchResult = {
  matchId: KnockoutMatchId
  stage: KnockoutStage
  format: KnockoutRoundFormat
  teamAId: string | null
  teamBId: string | null
  status: KnockoutMatchStatus
  finished: boolean
  winnerTeamId: string | null
  loserTeamId: string | null
  decided: boolean
  /** False when the raw data breaks a knockout rule. */
  valid: boolean
  reason: KnockoutDecisionReason | null
  roundsA: number
  roundsB: number
  drawnRounds: number
  roundsPlayed: number
  ignoredRounds: number
  earlyStopped: boolean
  miniGamePointsA: number
  miniGamePointsB: number
  miniGameRecorded: boolean
  requiresMiniGame: boolean
  requiresSuddenDeath: boolean
  suddenDeathRoundNumber: number | null
  /** Human-readable explanation when `decided` is false or `valid` is false. */
  rejection: string | null
}

export const KNOCKOUT_MATCH_META: Record<
  KnockoutMatchId,
  { stage: KnockoutStage; format: KnockoutRoundFormat }
> = {
  QF1: { stage: 'quarter_final', format: 3 },
  QF2: { stage: 'quarter_final', format: 3 },
  QF3: { stage: 'quarter_final', format: 3 },
  QF4: { stage: 'quarter_final', format: 3 },
  SF1: { stage: 'semi_final', format: 3 },
  SF2: { stage: 'semi_final', format: 3 },
  F: { stage: 'final', format: 5 },
}

/** Which quarter-final slots feed each quarter-final match. */
export const QUARTER_FINAL_SLOT_MATCH: Record<
  QuarterFinalSlot,
  KnockoutMatchId
> = {
  QF1A: 'QF1',
  QF1B: 'QF1',
  QF2A: 'QF2',
  QF2B: 'QF2',
  QF3A: 'QF3',
  QF3B: 'QF3',
  QF4A: 'QF4',
  QF4B: 'QF4',
}

export const QUARTER_FINAL_SLOT_SIDE: Record<
  QuarterFinalSlot,
  'a' | 'b'
> = {
  QF1A: 'a',
  QF1B: 'b',
  QF2A: 'a',
  QF2B: 'b',
  QF3A: 'a',
  QF3B: 'b',
  QF4A: 'a',
  QF4B: 'b',
}

/**
 * A later match is filled from the winners of these two earlier matches.
 * Quarter-finals have no sources; their teams come from the admin's slots.
 */
export const KNOCKOUT_MATCH_SOURCES: Record<
  KnockoutMatchId,
  readonly [KnockoutMatchId | null, KnockoutMatchId | null]
> = {
  QF1: [null, null],
  QF2: [null, null],
  QF3: [null, null],
  QF4: [null, null],
  SF1: ['QF1', 'QF2'],
  SF2: ['QF3', 'QF4'],
  F: ['SF1', 'SF2'],
}

/** The next match a winner advances to, or null for the final. */
export const KNOCKOUT_NEXT_MATCH: Record<
  KnockoutMatchId,
  KnockoutMatchId | null
> = {
  QF1: 'SF1',
  QF2: 'SF1',
  QF3: 'SF2',
  QF4: 'SF2',
  SF1: 'F',
  SF2: 'F',
  F: null,
}

export type QuarterFinalSlots = Record<QuarterFinalSlot, string | null>

export type KnockoutSlotAuditEntry = {
  action: 'slot_changed'
  slot: QuarterFinalSlot
  fromTeamId: string | null
  toTeamId: string | null
  actorLabel: string
  at: string
}

export type KnockoutLockAuditEntry = {
  action: 'bracket_locked'
  actorLabel: string
  at: string
}

export type KnockoutAuditEntry =
  | KnockoutSlotAuditEntry
  | KnockoutLockAuditEntry

export type KnockoutBracket = {
  locked: boolean
  lockedAt: string | null
  slots: QuarterFinalSlots
  matches: Partial<Record<KnockoutMatchId, KnockoutMatchInput>>
  audit: KnockoutAuditEntry[]
}

export type KnockoutAuditOptions = {
  actorLabel?: string
  /** Injectable clock for deterministic tests. */
  at?: string
}

export type ResolvedKnockoutMatch = {
  id: KnockoutMatchId
  stage: KnockoutStage
  format: KnockoutRoundFormat
  teamAId: string | null
  teamBId: string | null
  sourceA: 'slot' | 'winner' | null
  sourceB: 'slot' | 'winner' | null
  /** Earlier matches whose winners are still needed. */
  waitingOn: KnockoutMatchId[]
  result: KnockoutMatchResult | null
  winnerTeamId: string | null
  status: KnockoutMatchStatus
}

export type ResolvedKnockoutBracket = {
  locked: boolean
  lockedAt: string | null
  slots: QuarterFinalSlots
  matches: Record<KnockoutMatchId, ResolvedKnockoutMatch>
  championTeamId: string | null
}

type FinishOptions = {
  winnerTeamId: string | null
  reason: KnockoutDecisionReason | null
  rejection?: string | null
  requiresMiniGame?: boolean
  requiresSuddenDeath?: boolean
  suddenDeathRoundNumber?: number | null
  miniGamePointsA?: number
  miniGamePointsB?: number
}

function majorityFor(format: KnockoutRoundFormat): number {
  return Math.ceil(format / 2)
}

function sumMiniGamePoints(
  match: KnockoutMatchInput,
  teamId: string | null,
): number {
  if (!teamId) return 0
  return (match.miniGameScores ?? [])
    .filter((score) => score.teamId === teamId)
    .reduce((total, score) => total + score.points, 0)
}

function hasMiniGameScore(
  match: KnockoutMatchInput,
  teamId: string | null,
): boolean {
  if (!teamId) return false
  return (match.miniGameScores ?? []).some((score) => score.teamId === teamId)
}

function isSuddenDeath(round: KnockoutRoundInput): boolean {
  return round.isSuddenDeath === true
}

/**
 * Derives a knockout match from raw rounds and mini-game totals.
 *
 * Order of precedence:
 *   1. a special outcome (no-show or disqualification);
 *   2. round wins, with the early stop at 2 of 3 or 3 of 5;
 *   3. the mini-game when the rounds are tied;
 *   4. sudden-death rounds when the mini-game is also tied.
 */
export function deriveKnockoutMatchResult(
  match: KnockoutMatchInput,
): KnockoutMatchResult {
  const meta = KNOCKOUT_MATCH_META[match.id]
  const format = meta.format
  const status = match.status ?? 'finished'
  const problems: string[] = []

  const rounds = [...(match.rounds ?? [])].sort(
    (left, right) => left.roundNumber - right.roundNumber,
  )
  const regularRounds = rounds.filter((round) => !isSuddenDeath(round))
  const suddenDeathRounds = rounds.filter(isSuddenDeath)

  const regulationRounds = regularRounds.filter(
    (round) => round.roundNumber <= format,
  )
  const overflowRounds = regularRounds.filter(
    (round) => round.roundNumber > format,
  )

  const majority = majorityFor(format)

  for (let index = 0; index < regulationRounds.length; index += 1) {
    if (regulationRounds[index].roundNumber !== index + 1) {
      problems.push(
        `Regular rounds must be numbered 1 to ${regulationRounds.length} without gaps.`,
      )
      break
    }
  }

  if (overflowRounds.length > 0) {
    problems.push(
      `A ${format}-round match cannot contain regular round ${overflowRounds[0].roundNumber}.`,
    )
  }

  for (let index = 0; index < suddenDeathRounds.length; index += 1) {
    const expected = format + index + 1
    if (suddenDeathRounds[index].roundNumber !== expected) {
      problems.push(
        `Sudden-death rounds must be numbered consecutively from round ${format + 1}.`,
      )
      break
    }
  }

  if (
    suddenDeathRounds.length > 0 &&
    regulationRounds.length < format
  ) {
    problems.push(
      `All ${format} regular rounds must be recorded before sudden death starts.`,
    )
  }

  let roundsA = 0
  let roundsB = 0
  let drawnRounds = 0
  let roundsPlayed = 0

  for (const round of regulationRounds) {
    if (roundsA >= majority || roundsB >= majority) break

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
  const earlyStopped = majorityReached && roundsPlayed < format
  const ignoredRounds = rounds.length - roundsPlayed

  const miniGamePointsA = sumMiniGamePoints(match, match.teamAId)
  const miniGamePointsB = sumMiniGamePoints(match, match.teamBId)
  const miniGameRecorded =
    hasMiniGameScore(match, match.teamAId) &&
    hasMiniGameScore(match, match.teamBId)

  const unknownScore = (match.miniGameScores ?? []).find(
    (score) =>
      score.teamId !== match.teamAId && score.teamId !== match.teamBId,
  )
  if (unknownScore) {
    problems.push(
      `Mini-game score references a team that is not in ${match.id}.`,
    )
  }

  const finish = (options: FinishOptions): KnockoutMatchResult => {
    const winnerTeamId = options.winnerTeamId
    const loserTeamId =
      winnerTeamId === match.teamAId
        ? match.teamBId
        : winnerTeamId === match.teamBId
          ? match.teamAId
          : null
    const rejection =
      options.rejection ??
      problems[0] ??
      (winnerTeamId ? null : 'The match has no winner.')

    return {
      matchId: match.id,
      stage: meta.stage,
      format,
      teamAId: match.teamAId,
      teamBId: match.teamBId,
      status,
      finished: status === 'finished',
      winnerTeamId,
      loserTeamId,
      decided: winnerTeamId !== null,
      valid: problems.length === 0,
      reason: options.reason,
      roundsA,
      roundsB,
      drawnRounds,
      roundsPlayed,
      ignoredRounds,
      earlyStopped,
      miniGamePointsA: options.miniGamePointsA ?? miniGamePointsA,
      miniGamePointsB: options.miniGamePointsB ?? miniGamePointsB,
      miniGameRecorded,
      requiresMiniGame: options.requiresMiniGame ?? false,
      requiresSuddenDeath: options.requiresSuddenDeath ?? false,
      suddenDeathRoundNumber: options.suddenDeathRoundNumber ?? null,
      rejection,
    }
  }

  if (!match.teamAId || !match.teamBId) {
    problems.push('Both teams must be set before the match can be decided.')
    return finish({ winnerTeamId: null, reason: null })
  }

  if (match.teamAId === match.teamBId) {
    problems.push('A team cannot play itself.')
    return finish({ winnerTeamId: null, reason: null })
  }

  if (match.specialOutcome === 'both_lose') {
    problems.push('Both-lose is not allowed in a knockout match.')
    return finish({ winnerTeamId: null, reason: null })
  }

  if (match.specialOutcome === 'no_show') {
    const absentTeamId = match.specialOutcomeTeamId ?? null

    if (absentTeamId === match.teamAId) {
      return finish({
        winnerTeamId: match.teamBId,
        reason: 'no_show',
        miniGamePointsA: 0,
        miniGamePointsB: 0,
      })
    }

    if (absentTeamId === match.teamBId) {
      return finish({
        winnerTeamId: match.teamAId,
        reason: 'no_show',
        miniGamePointsA: 0,
        miniGamePointsB: 0,
      })
    }

    problems.push('The no-show team must be one of the two match teams.')
    return finish({ winnerTeamId: null, reason: null })
  }

  if (match.specialOutcome === 'disqualification') {
    const pointsA = match.awardedPointsA ?? 0
    const pointsB = match.awardedPointsB ?? 0

    if (pointsA === pointsB) {
      problems.push(
        'A disqualified match must award different points to the two teams.',
      )
      return finish({ winnerTeamId: null, reason: null })
    }

    return finish({
      winnerTeamId: pointsA > pointsB ? match.teamAId : match.teamBId,
      reason: 'disqualification',
    })
  }

  if (majorityReached) {
    if (suddenDeathRounds.length > 0) {
      problems.push(
        'Sudden-death rounds are not allowed once a team has won the majority of regular rounds.',
      )
    }

    return finish({
      winnerTeamId: roundsA > roundsB ? match.teamAId : match.teamBId,
      reason: 'rounds',
    })
  }

  if (regulationRounds.length < format) {
    return finish({
      winnerTeamId: null,
      reason: null,
      rejection: `The match is not complete: only ${regulationRounds.length} of ${format} regular rounds are recorded.`,
    })
  }

  // No majority after the full format means the round wins are tied.
  const needsMiniGame = true

  if (!miniGameRecorded) {
    return finish({
      winnerTeamId: null,
      reason: null,
      requiresMiniGame: needsMiniGame,
      rejection: `Round wins are tied ${roundsA}-${roundsB}. Enter both mini-game totals to decide the match.`,
    })
  }

  if (miniGamePointsA !== miniGamePointsB) {
    if (suddenDeathRounds.length > 0) {
      problems.push(
        'Sudden-death rounds are only allowed when the mini-game is also tied.',
      )
    }

    return finish({
      winnerTeamId:
        miniGamePointsA > miniGamePointsB ? match.teamAId : match.teamBId,
      reason: 'mini_game',
      requiresMiniGame: needsMiniGame,
    })
  }

  const decisiveSuddenDeath = suddenDeathRounds.find(
    (round) => round.outcome !== 'draw',
  )

  if (!decisiveSuddenDeath) {
    return finish({
      winnerTeamId: null,
      reason: null,
      requiresMiniGame: needsMiniGame,
      requiresSuddenDeath: true,
      rejection:
        suddenDeathRounds.length === 0
          ? `Round wins and the mini-game are tied ${roundsA}-${roundsB} / ${miniGamePointsA}-${miniGamePointsB}. Play a sudden-death round.`
          : 'The sudden-death rounds are tied. Play another sudden-death round.',
    })
  }

  return finish({
    winnerTeamId:
      decisiveSuddenDeath.outcome === 'win_a'
        ? match.teamAId
        : match.teamBId,
    reason: 'sudden_death',
    requiresMiniGame: needsMiniGame,
    requiresSuddenDeath: true,
    suddenDeathRoundNumber: decisiveSuddenDeath.roundNumber,
  })
}

/**
 * The write-path guard. Throws when a match cannot be accepted as a decided
 * knockout result. A finished knockout match always has a winner.
 */
export function assertKnockoutMatchDecided(
  match: KnockoutMatchInput,
): KnockoutMatchResult {
  const result = deriveKnockoutMatchResult(match)

  if (!result.valid) {
    throw new Error(
      `KNOCKOUT_INVALID: ${match.id}: ${result.rejection ?? 'The result breaks a knockout rule.'}`,
    )
  }

  if (!result.decided) {
    throw new Error(
      `KNOCKOUT_UNDECIDED: ${match.id}: ${result.rejection ?? 'A knockout match cannot finish undecided.'}`,
    )
  }

  return result
}

export function createEmptyKnockoutBracket(): KnockoutBracket {
  const slots = Object.fromEntries(
    QUARTER_FINAL_SLOTS.map((slot) => [slot, null]),
  ) as QuarterFinalSlots

  return {
    locked: false,
    lockedAt: null,
    slots,
    matches: {},
    audit: [],
  }
}

export function isKnockoutBracketComplete(bracket: KnockoutBracket): boolean {
  const assigned = QUARTER_FINAL_SLOTS.map((slot) => bracket.slots[slot]).filter(
    (teamId): teamId is string => Boolean(teamId),
  )

  return (
    assigned.length === KNOCKOUT_TEAM_COUNT &&
    new Set(assigned).size === KNOCKOUT_TEAM_COUNT
  )
}

/**
 * Places a team in a quarter-final slot, or clears it with `null`.
 *
 * Refused once the bracket is locked, when the slot is unknown, or when the
 * team already occupies another slot. A real change appends one audit entry.
 */
export function setQuarterFinalSlot(
  bracket: KnockoutBracket,
  slot: QuarterFinalSlot,
  teamId: string | null,
  options: KnockoutAuditOptions = {},
): KnockoutBracket {
  if (bracket.locked) {
    throw new Error(
      'KNOCKOUT_LOCKED: The bracket is locked; quarter-final slots cannot change.',
    )
  }

  if (!(QUARTER_FINAL_SLOTS as readonly string[]).includes(slot)) {
    throw new Error(`Unknown quarter-final slot "${slot}".`)
  }

  const nextTeamId = teamId && teamId.trim() ? teamId : null
  const previousTeamId = bracket.slots[slot]

  if (nextTeamId !== null) {
    const occupiedSlot = QUARTER_FINAL_SLOTS.find(
      (other) =>
        other !== slot && bracket.slots[other] === nextTeamId,
    )

    if (occupiedSlot) {
      throw new Error(
        `KNOCKOUT_TEAM_DUPLICATE: That team already occupies slot ${occupiedSlot}.`,
      )
    }
  }

  if (previousTeamId === nextTeamId) return bracket

  const at = options.at ?? new Date().toISOString()
  const actorLabel = options.actorLabel ?? 'admin'

  return {
    ...bracket,
    slots: {
      ...bracket.slots,
      [slot]: nextTeamId,
    },
    audit: [
      ...bracket.audit,
      {
        action: 'slot_changed',
        slot,
        fromTeamId: previousTeamId,
        toTeamId: nextTeamId,
        actorLabel,
        at,
      },
    ],
  }
}

/** Locks the bracket permanently. All eight slots must hold distinct teams. */
export function lockKnockoutBracket(
  bracket: KnockoutBracket,
  options: KnockoutAuditOptions = {},
): KnockoutBracket {
  if (bracket.locked) {
    throw new Error('KNOCKOUT_LOCKED: The bracket is already locked.')
  }

  if (!isKnockoutBracketComplete(bracket)) {
    throw new Error(
      `KNOCKOUT_INCOMPLETE: Place ${KNOCKOUT_TEAM_COUNT} distinct teams in the eight quarter-final slots before locking.`,
    )
  }

  const at = options.at ?? new Date().toISOString()

  return {
    ...bracket,
    locked: true,
    lockedAt: at,
    audit: [
      ...bracket.audit,
      {
        action: 'bracket_locked',
        actorLabel: options.actorLabel ?? 'admin',
        at,
      },
    ],
  }
}

function isAdvancingResult(result: KnockoutMatchResult | null): boolean {
  return Boolean(
    result && result.finished && result.valid && result.decided && result.winnerTeamId,
  )
}

/**
 * Resolves the whole bracket from the slot assignments and raw match results.
 *
 * Quarter-final teams always come from the admin's slots. Semi-final and final
 * teams come only from winners of the previous round, so changing a winner in
 * the pure data immediately changes who appears in the next round.
 */
export function resolveKnockoutBracket(
  bracket: KnockoutBracket,
): ResolvedKnockoutBracket {
  const resolved = {} as Record<KnockoutMatchId, ResolvedKnockoutMatch>

  const winnerOf = (matchId: KnockoutMatchId): string | null => {
    const match = resolved[matchId]
    return match && isAdvancingResult(match.result)
      ? match.result?.winnerTeamId ?? null
      : null
  }

  for (const matchId of KNOCKOUT_MATCH_IDS) {
    const meta = KNOCKOUT_MATCH_META[matchId]
    const [sourceA, sourceB] = KNOCKOUT_MATCH_SOURCES[matchId]

    let teamAId: string | null = null
    let teamBId: string | null = null
    let sourceALabel: 'slot' | 'winner' | null = null
    let sourceBLabel: 'slot' | 'winner' | null = null
    const waitingOn: KnockoutMatchId[] = []

    if (meta.stage === 'quarter_final') {
      const slotA = (Object.keys(QUARTER_FINAL_SLOT_MATCH) as QuarterFinalSlot[]).find(
        (slot) =>
          QUARTER_FINAL_SLOT_MATCH[slot] === matchId &&
          QUARTER_FINAL_SLOT_SIDE[slot] === 'a',
      )
      const slotB = (Object.keys(QUARTER_FINAL_SLOT_MATCH) as QuarterFinalSlot[]).find(
        (slot) =>
          QUARTER_FINAL_SLOT_MATCH[slot] === matchId &&
          QUARTER_FINAL_SLOT_SIDE[slot] === 'b',
      )

      teamAId = slotA ? bracket.slots[slotA] : null
      teamBId = slotB ? bracket.slots[slotB] : null
      sourceALabel = teamAId ? 'slot' : null
      sourceBLabel = teamBId ? 'slot' : null
    } else {
      if (sourceA) {
        teamAId = winnerOf(sourceA)
        sourceALabel = teamAId ? 'winner' : null
        if (!teamAId) waitingOn.push(sourceA)
      }

      if (sourceB) {
        teamBId = winnerOf(sourceB)
        sourceBLabel = teamBId ? 'winner' : null
        if (!teamBId) waitingOn.push(sourceB)
      }
    }

    const input = bracket.matches[matchId]
    const status: KnockoutMatchStatus =
      input?.status ?? (input?.rounds?.length ? 'finished' : 'scheduled')

    const result =
      input && teamAId && teamBId
        ? deriveKnockoutMatchResult({
            ...input,
            teamAId,
            teamBId,
            status,
          })
        : null

    const winnerTeamId = isAdvancingResult(result)
      ? result?.winnerTeamId ?? null
      : null

    resolved[matchId] = {
      id: matchId,
      stage: meta.stage,
      format: meta.format,
      teamAId,
      teamBId,
      sourceA: sourceALabel,
      sourceB: sourceBLabel,
      waitingOn,
      result,
      winnerTeamId,
      status,
    }
  }

  return {
    locked: bracket.locked,
    lockedAt: bracket.lockedAt,
    slots: bracket.slots,
    matches: resolved,
    championTeamId: winnerOf('F'),
  }
}
