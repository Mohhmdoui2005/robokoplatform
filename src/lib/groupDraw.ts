/**
 * Pure group draw logic.
 *
 * No Supabase, no React. Given the 15 qualified teams with their levels,
 * produces a deterministic random draw of 5 groups (A–E) with one team
 * of each level per group. The admin can preview, redo, and lock.
 */

export type GroupDrawTeam = {
  id: string
  name: string
  level: 1 | 2 | 3
}

export type GroupDrawGroup = {
  label: 'A' | 'B' | 'C' | 'D' | 'E'
  level1TeamId: string
  level2TeamId: string
  level3TeamId: string
}

export type GroupDrawPreview = {
  groups: GroupDrawGroup[]
  seed: number
}

/**
 * Validates that exactly 15 teams are provided, 5 per level.
 */
export function validateTeamsForDraw(teams: GroupDrawTeam[]): void {
  if (teams.length !== 15) {
    throw new Error(`Expected 15 teams, got ${teams.length}`)
  }

  const byLevel = new Map<number, GroupDrawTeam[]>()
  for (const team of teams) {
    if (team.level < 1 || team.level > 3) {
      throw new Error(`Team ${team.name} has invalid level ${team.level}`)
    }
    const arr = byLevel.get(team.level) ?? []
    arr.push(team)
    byLevel.set(team.level, arr)
  }

  for (const level of [1, 2, 3]) {
    const arr = byLevel.get(level) ?? []
    if (arr.length !== 5) {
      throw new Error(`Expected 5 teams at level ${level}, got ${arr.length}`)
    }
  }
}

/**
 * Generates a random draw using a seed for reproducibility.
 * Returns the groups and the seed used.
 */
export function generateDraw(
  teams: GroupDrawTeam[],
  seed?: number,
): GroupDrawPreview {
  validateTeamsForDraw(teams)

  const rng = seed !== undefined ? new SeededRandom(seed) : new MathRandom()

  const byLevel = new Map<number, GroupDrawTeam[]>()
  for (const team of teams) {
    const arr = byLevel.get(team.level) ?? []
    arr.push(team)
    byLevel.set(team.level, arr)
  }

  // Shuffle each level independently
  for (const level of [1, 2, 3]) {
    shuffleInPlace(byLevel.get(level)!, rng)
  }

  const groups: GroupDrawGroup[] = []
  const labels: GroupDrawGroup['label'][] = ['A', 'B', 'C', 'D', 'E']

  for (let i = 0; i < 5; i++) {
    groups.push({
      label: labels[i],
      level1TeamId: byLevel.get(1)![i].id,
      level2TeamId: byLevel.get(2)![i].id,
      level3TeamId: byLevel.get(3)![i].id,
    })
  }

  return { groups, seed: seed ?? Date.now() }
}

/**
 * Validates a locked draw structure (from preview or admin input).
 * Checks: 5 groups A-E, each with 3 distinct team IDs, all 15 teams present once,
 * and each team matches its declared level.
 */
export function validateLockedDraw(
  groups: GroupDrawGroup[],
  teams: GroupDrawTeam[],
): void {
  if (groups.length !== 5) {
    throw new Error(`Expected 5 groups, got ${groups.length}`)
  }

  const expectedLabels = ['A', 'B', 'C', 'D', 'E']
  const seenLabels = new Set<string>()
  const seenTeamIds = new Set<string>()
  const teamById = new Map(teams.map((t) => [t.id, t]))

  for (const group of groups) {
    if (!expectedLabels.includes(group.label)) {
      throw new Error(`Invalid group label: ${group.label}`)
    }
    if (seenLabels.has(group.label)) {
      throw new Error(`Duplicate group label: ${group.label}`)
    }
    seenLabels.add(group.label)

    const ids = [
      group.level1TeamId,
      group.level2TeamId,
      group.level3TeamId,
    ]

    if (new Set(ids).size !== 3) {
      throw new Error(`Group ${group.label} has duplicate teams`)
    }

    for (const id of ids) {
      if (seenTeamIds.has(id)) {
        throw new Error(`Team ${id} appears in multiple groups`)
      }
      seenTeamIds.add(id)

      const team = teamById.get(id)
      if (!team) {
        throw new Error(`Team ${id} not found in qualified teams`)
      }

      // Verify level matches position
      if (
        (id === group.level1TeamId && team.level !== 1) ||
        (id === group.level2TeamId && team.level !== 2) ||
        (id === group.level3TeamId && team.level !== 3)
      ) {
        throw new Error(
          `Team ${team.name} (level ${team.level}) placed in wrong level slot in group ${group.label}`,
        )
      }
    }
  }

  if (seenTeamIds.size !== 15) {
    throw new Error(`Expected 15 distinct teams, got ${seenTeamIds.size}`)
  }
}

/**
 * Generates the 15 group matches (round-robin within each group of 3).
 * Each group produces 3 matches: (1,2), (2,3), (1,3).
 * Returns match drafts ready for insertion.
 */
export type GroupMatchDraft = {
  groupId: string
  teamAId: string
  teamBId: string
  stage: 'Group'
  roundFormat: 3
  matchType: 'normal'
  status: 'scheduled'
  matchOrder: number
}

export function generateGroupMatches(
  groups: Array<{ id: string; label: string }>,
  groupMembers: Map<string, string[]>, // groupId -> [level1, level2, level3] team IDs
): GroupMatchDraft[] {
  const matches: GroupMatchDraft[] = []

  for (const group of groups) {
    const members = groupMembers.get(group.id)
    if (!members || members.length !== 3) {
      throw new Error(`Group ${group.label} does not have exactly 3 teams`)
    }

    const [t1, t2, t3] = members

    matches.push(
      { groupId: group.id, teamAId: t1, teamBId: t2, stage: 'Group', roundFormat: 3, matchType: 'normal', status: 'scheduled', matchOrder: 0 },
      { groupId: group.id, teamAId: t2, teamBId: t3, stage: 'Group', roundFormat: 3, matchType: 'normal', status: 'scheduled', matchOrder: 0 },
      { groupId: group.id, teamAId: t1, teamBId: t3, stage: 'Group', roundFormat: 3, matchType: 'normal', status: 'scheduled', matchOrder: 0 },
    )
  }

  return matches
}

/**
 * Checks if a team has back-to-back matches in the same or adjacent time slots.
 * Returns a warning message if so.
 */
export function checkBackToBack(
  teamId: string,
  proposedOrder: number,
  existingMatches: Array<{ teamAId: string; teamBId: string; matchOrder: number }>,
): string | null {
  const teamMatches = existingMatches.filter(
    (m) => m.teamAId === teamId || m.teamBId === teamId,
  )

  for (const existing of teamMatches) {
    if (existing.matchOrder === proposedOrder) {
      return `This team already has a match in slot ${proposedOrder}.`
    }
    if (Math.abs(existing.matchOrder - proposedOrder) === 1) {
      return `This team plays in adjacent slot ${existing.matchOrder} (back-to-back).`
    }
  }

  return null
}

// --- Simple RNG implementations ---

interface RandomSource {
  next(): number
}

class MathRandom implements RandomSource {
  next(): number {
    return Math.random()
  }
}

class SeededRandom implements RandomSource {
  private state: number

  constructor(seed: number) {
    // Simple LCG
    this.state = (seed >>> 0) || 1
  }

  next(): number {
    // Numerical Recipes LCG
    this.state = (this.state * 1664525 + 1013904223) >>> 0
    return this.state / 0x100000000
  }
}

function shuffleInPlace<T>(array: T[], rng: RandomSource): void {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1))
    ;[array[i], array[j]] = [array[j], array[i]]
  }
}