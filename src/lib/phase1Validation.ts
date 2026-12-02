import type { MatchCsvRow } from './csv'

export const PHASE1_TARGET_MATCHES = 3

export type Phase1Team = {
  id: string
  name: string
  status?: string
}

export type Phase1Arena = {
  id: string
  number: number
  name: string
}

export type MatchValues = {
  teamAId: string | null
  teamBId: string | null
  arenaId: string | null
  matchOrder: number | null
}

export type MatchCandidate = MatchValues & {
  key: string
  line?: number
  teamALabel?: string
  teamBLabel?: string
  arenaLabel?: string
  orderLabel?: string
}

export type ExistingMatch = {
  id: string
  teamAId: string
  teamBId: string
  arenaId: string | null
  matchOrder: number
}

export type IssueSeverity = 'error' | 'warning'

export type ValidationIssue = {
  severity: IssueSeverity
  message: string
}

export type CandidateResult = {
  candidate: MatchCandidate
  issues: ValidationIssue[]
  errors: ValidationIssue[]
  warnings: ValidationIssue[]
}

export type ValidationResult = {
  rows: CandidateResult[]
  batchWarnings: ValidationIssue[]
  errorCount: number
  warningCount: number
  teamCounts: Map<string, number>
}

export type TeamMatchSummary = {
  team: Phase1Team
  count: number
  missing: number
  extra: number
}

function issue(severity: IssueSeverity, message: string): ValidationIssue {
  return { severity, message }
}

function pairKey(teamAId: string, teamBId: string): string {
  return [teamAId, teamBId].sort().join('|')
}

function increment(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1)
}

function addIssue(list: ValidationIssue[], next: ValidationIssue) {
  if (!list.some((item) => item.severity === next.severity && item.message === next.message)) {
    list.push(next)
  }
}

/**
 * Counts every Phase 1 match per team, including teams with zero matches.
 * Sorted by the lowest count first so gaps are easy to spot.
 */
export function summarizeTeamMatches(
  teams: Phase1Team[],
  matches: ReadonlyArray<{ teamAId: string; teamBId: string }>,
): TeamMatchSummary[] {
  const counts = new Map<string, number>()
  for (const team of teams) counts.set(team.id, 0)

  for (const match of matches) {
    increment(counts, match.teamAId)
    increment(counts, match.teamBId)
  }

  return teams
    .map((team) => {
      const count = counts.get(team.id) ?? 0
      return {
        team,
        count,
        missing: Math.max(0, PHASE1_TARGET_MATCHES - count),
        extra: Math.max(0, count - PHASE1_TARGET_MATCHES),
      }
    })
    .sort((left, right) => {
      if (left.count !== right.count) return left.count - right.count
      return left.team.name.localeCompare(right.team.name)
    })
}

/**
 * Validates a complete proposed set of matches. Rows with errors are excluded
 * from team counts and conflict checks, so the warning preview is not distorted
 * by rows that cannot be saved anyway.
 */
export function validateCandidates({
  candidates,
  existing,
  teams,
  arenas,
  editingId,
}: {
  candidates: MatchCandidate[]
  existing: ExistingMatch[]
  teams: Phase1Team[]
  arenas: Phase1Arena[]
  editingId?: string
}): ValidationResult {
  const teamById = new Map(teams.map((team) => [team.id, team]))
  const arenaById = new Map(arenas.map((arena) => [arena.id, arena]))
  const baseExisting = editingId
    ? existing.filter((match) => match.id !== editingId)
    : existing

  const issuesByKey = new Map<string, ValidationIssue[]>()
  const proposed: Array<{
    key: string
    teamAId: string
    teamBId: string
    arenaId: string
    matchOrder: number
  }> = []

  for (const candidate of candidates) {
    const issues: ValidationIssue[] = []

    const teamA = candidate.teamAId
      ? teamById.get(candidate.teamAId)
      : undefined
    const teamB = candidate.teamBId
      ? teamById.get(candidate.teamBId)
      : undefined

    if (!candidate.teamAId) {
      issues.push(
        issue(
          'error',
          candidate.teamALabel
            ? `Unknown team "${candidate.teamALabel}".`
            : 'Team A is required.',
        ),
      )
    } else if (!teamA) {
      issues.push(issue('error', 'Unknown team in Team A.'))
    }

    if (!candidate.teamBId) {
      issues.push(
        issue(
          'error',
          candidate.teamBLabel
            ? `Unknown team "${candidate.teamBLabel}".`
            : 'Team B is required.',
        ),
      )
    } else if (!teamB) {
      issues.push(issue('error', 'Unknown team in Team B.'))
    }

    if (candidate.teamAId && candidate.teamBId && candidate.teamAId === candidate.teamBId) {
      issues.push(issue('error', 'Team A and Team B must be different teams.'))
    }

    if (!candidate.arenaId) {
      issues.push(
        issue(
          'error',
          candidate.arenaLabel
            ? `Unknown arena "${candidate.arenaLabel}". Use "Dohyo 1" or "1".`
            : 'Arena is required.',
        ),
      )
    } else if (!arenaById.has(candidate.arenaId)) {
      issues.push(issue('error', 'Unknown arena.'))
    }

    if (candidate.matchOrder === null) {
      issues.push(
        issue(
          'error',
          candidate.orderLabel
            ? 'Order must be a whole number 0 or greater.'
            : 'Order is required.',
        ),
      )
    } else if (!Number.isInteger(candidate.matchOrder) || candidate.matchOrder < 0) {
      issues.push(issue('error', 'Order must be a whole number 0 or greater.'))
    }

    const validForMatching =
      Boolean(teamA) &&
      Boolean(teamB) &&
      candidate.teamAId !== candidate.teamBId &&
      Boolean(candidate.arenaId) &&
      arenaById.has(candidate.arenaId as string) &&
      candidate.matchOrder !== null &&
      Number.isInteger(candidate.matchOrder) &&
      candidate.matchOrder >= 0

    if (
      validForMatching &&
      teamA &&
      teamB &&
      candidate.teamAId &&
      candidate.teamBId &&
      candidate.arenaId &&
      candidate.matchOrder !== null
    ) {
      proposed.push({
        key: candidate.key,
        teamAId: candidate.teamAId,
        teamBId: candidate.teamBId,
        arenaId: candidate.arenaId,
        matchOrder: candidate.matchOrder,
      })
    }

    issuesByKey.set(candidate.key, issues)
  }

  const counts = new Map<string, number>()
  for (const team of teams) counts.set(team.id, 0)

  for (const match of baseExisting) {
    increment(counts, match.teamAId)
    increment(counts, match.teamBId)
  }
  for (const match of proposed) {
    increment(counts, match.teamAId)
    increment(counts, match.teamBId)
  }

  const existingPairs = new Set(
    baseExisting.map((match) => pairKey(match.teamAId, match.teamBId)),
  )
  const proposedPairs = new Map<string, number>()
  for (const match of proposed) {
    increment(proposedPairs, pairKey(match.teamAId, match.teamBId))
  }

  const existingSlotTeams = new Map<number, Set<string>>()
  for (const match of baseExisting) {
    const slot = existingSlotTeams.get(match.matchOrder) ?? new Set<string>()
    slot.add(match.teamAId)
    slot.add(match.teamBId)
    existingSlotTeams.set(match.matchOrder, slot)
  }

  const proposedSlotTeams = new Map<number, Map<string, number>>()
  for (const match of proposed) {
    const slot = proposedSlotTeams.get(match.matchOrder) ?? new Map<string, number>()
    increment(slot, match.teamAId)
    increment(slot, match.teamBId)
    proposedSlotTeams.set(match.matchOrder, slot)
  }

  for (const match of proposed) {
    const issues = issuesByKey.get(match.key)
    if (!issues) continue

    const teamA = teamById.get(match.teamAId)
    const teamB = teamById.get(match.teamBId)
    if (!teamA || !teamB) continue

    const pair = pairKey(match.teamAId, match.teamBId)
    if (existingPairs.has(pair)) {
      addIssue(
        issues,
        issue(
          'warning',
          `Rematch: ${teamA.name} and ${teamB.name} already have a Phase 1 match.`,
        ),
      )
    } else if ((proposedPairs.get(pair) ?? 0) > 1) {
      addIssue(
        issues,
        issue(
          'warning',
          `Rematch: ${teamA.name} and ${teamB.name} also appear together in another row.`,
        ),
      )
    }

    for (const team of [teamA, teamB]) {
      if (existingSlotTeams.get(match.matchOrder)?.has(team.id)) {
        addIssue(
          issues,
          issue(
            'warning',
            `${team.name} already has a match in slot ${match.matchOrder}.`,
          ),
        )
      } else if ((proposedSlotTeams.get(match.matchOrder)?.get(team.id) ?? 0) > 1) {
        addIssue(
          issues,
          issue(
            'warning',
            `${team.name} also appears in slot ${match.matchOrder} in another row.`,
          ),
        )
      }

      const count = counts.get(team.id) ?? 0
      if (count !== PHASE1_TARGET_MATCHES) {
        addIssue(
          issues,
          issue(
            'warning',
            `${team.name} would have ${count} match${count === 1 ? '' : 'es'} (target ${PHASE1_TARGET_MATCHES}).`,
          ),
        )
      }
    }
  }

  const rows: CandidateResult[] = candidates.map((candidate) => {
    const issues = issuesByKey.get(candidate.key) ?? []
    return {
      candidate,
      issues,
      errors: issues.filter((item) => item.severity === 'error'),
      warnings: issues.filter((item) => item.severity === 'warning'),
    }
  })

  const batchWarnings: ValidationIssue[] = []
  if (teams.length < 2) {
    batchWarnings.push(issue('warning', 'At least two teams are needed to create a match.'))
  }
  if (teams.length > 0 && teams.length % 2 !== 0) {
    batchWarnings.push(
      issue(
        'warning',
        `Odd team count (${teams.length}). Every team cannot play exactly ${PHASE1_TARGET_MATCHES} matches.`,
      ),
    )
  }

  const errorCount = rows.reduce((total, row) => total + row.errors.length, 0)
  const warningCount =
    rows.reduce((total, row) => total + row.warnings.length, 0) + batchWarnings.length

  return { rows, batchWarnings, errorCount, warningCount, teamCounts: counts }
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ')
}

function resolveArena(value: string, arenas: Phase1Arena[]): Phase1Arena | null {
  const text = normalizeName(value)
  if (!text) return null

  for (const arena of arenas) {
    if (String(arena.number) === text) return arena
    if (normalizeName(arena.name) === text) return arena
  }

  return null
}

/**
 * Resolves CSV text to team and arena ids. Unrecognised values stay null and
 * keep their raw label so the preview can explain exactly what was not found.
 */
export function prepareCsvCandidates(
  rows: MatchCsvRow[],
  teams: Phase1Team[],
  arenas: Phase1Arena[],
): MatchCandidate[] {
  const teamByName = new Map<string, Phase1Team>()
  for (const team of teams) teamByName.set(normalizeName(team.name), team)

  return rows.map((row) => {
    const teamA = teamByName.get(normalizeName(row.teamA))
    const teamB = teamByName.get(normalizeName(row.teamB))
    const arena = resolveArena(row.arena, arenas)
    const orderText = row.order.trim()
    const matchOrder = /^\d+$/.test(orderText) ? Number(orderText) : null

    return {
      key: `line-${row.line}`,
      line: row.line,
      teamAId: teamA?.id ?? null,
      teamBId: teamB?.id ?? null,
      arenaId: arena?.id ?? null,
      matchOrder,
      teamALabel: row.teamA,
      teamBLabel: row.teamB,
      arenaLabel: row.arena,
      orderLabel: orderText,
    }
  })
}
