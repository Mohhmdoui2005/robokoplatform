import test from 'node:test'
import assert from 'node:assert/strict'
import {
  validateTeamsForDraw,
  generateDraw,
  validateLockedDraw,
  generateGroupMatches,
  checkBackToBack,
  type GroupDrawTeam,
  type GroupDrawGroup,
} from '../src/lib/groupDraw.ts'

function makeTeams(): GroupDrawTeam[] {
  const teams: GroupDrawTeam[] = []
  for (let level = 1; level <= 3; level++) {
    for (let i = 1; i <= 5; i++) {
      const name = `L${level}-T${i}`
      teams.push({ id: name.toLowerCase(), name, level: level as 1 | 2 | 3 })
    }
  }
  return teams
}

test('validateTeamsForDraw accepts exactly 15 teams with 5 per level', () => {
  assert.doesNotThrow(() => validateTeamsForDraw(makeTeams()))
})

test('validateTeamsForDraw rejects wrong total count', () => {
  const teams = makeTeams()
  teams.pop()
  assert.throws(
    () => validateTeamsForDraw(teams),
    /Expected 15 teams, got 14/,
  )
})

test('validateTeamsForDraw rejects wrong count per level', () => {
  const teams = makeTeams()
  // Change one level-1 team to level 2
  teams[0] = { ...teams[0], level: 2 }
  assert.throws(
    () => validateTeamsForDraw(teams),
    /Expected 5 teams at level 1, got 4/,
  )
})

test('generateDraw produces 5 groups with one team per level each', () => {
  const teams = makeTeams()
  const { groups } = generateDraw(teams, 12345)

  assert.equal(groups.length, 5)

  const labels = groups.map((g) => g.label).sort()
  assert.deepEqual(labels, ['A', 'B', 'C', 'D', 'E'])

  // Each group has 3 distinct team IDs
  for (const group of groups) {
    const ids = [group.level1TeamId, group.level2TeamId, group.level3TeamId]
    assert.equal(new Set(ids).size, 3)
  }

  // All 15 teams appear exactly once
  const allIds = groups.flatMap((g) => [
    g.level1TeamId,
    g.level2TeamId,
    g.level3TeamId,
  ])
  assert.equal(new Set(allIds).size, 15)
})

test('generateDraw is deterministic with the same seed', () => {
  const teams = makeTeams()
  const draw1 = generateDraw(teams, 42)
  const draw2 = generateDraw(teams, 42)

  assert.deepEqual(draw1.groups, draw2.groups)
})

test('generateDraw differs with different seeds', () => {
  const teams = makeTeams()
  const draw1 = generateDraw(teams, 1)
  const draw2 = generateDraw(teams, 2)

  // Very unlikely to be identical with different seeds
  const same = draw1.groups.every((g, i) =>
    g.level1TeamId === draw2.groups[i].level1TeamId &&
    g.level2TeamId === draw2.groups[i].level2TeamId &&
    g.level3TeamId === draw2.groups[i].level3TeamId,
  )
  assert.equal(same, false)
})

test('validateLockedDraw accepts a valid draw', () => {
  const teams = makeTeams()
  const { groups } = generateDraw(teams, 999)
  assert.doesNotThrow(() => validateLockedDraw(groups, teams))
})

test('validateLockedDraw rejects duplicate team across groups', () => {
  const teams = makeTeams()
  const { groups } = generateDraw(teams, 111)

  // Duplicate team in group B
  const badGroups: GroupDrawGroup[] = [
    groups[0],
    { ...groups[1], level1TeamId: groups[0].level1TeamId },
    groups[2],
    groups[3],
    groups[4],
  ]

  assert.throws(
    () => validateLockedDraw(badGroups, teams),
    /appears in multiple groups/,
  )
})

test('validateLockedDraw rejects wrong level in slot', () => {
  const teams = makeTeams()
  const { groups } = generateDraw(teams, 222)

  // Put a level-2 team from group B into level-1 slot of group A
  // (avoiding duplicate within group A)
  const badGroups: GroupDrawGroup[] = [
    { ...groups[0], level1TeamId: groups[1].level2TeamId },
    groups[1],
    groups[2],
    groups[3],
    groups[4],
  ]

  assert.throws(
    () => validateLockedDraw(badGroups, teams),
    /wrong level slot/,
  )
})

test('validateLockedDraw rejects missing group', () => {
  const teams = makeTeams()
  const { groups } = generateDraw(teams, 333)

  assert.throws(
    () => validateLockedDraw(groups.slice(0, 4), teams),
    /Expected 5 groups, got 4/,
  )
})

test('validateLockedDraw rejects invalid label', () => {
  const teams = makeTeams()
  const { groups } = generateDraw(teams, 444)

  const badGroups: GroupDrawGroup[] = [
    { ...groups[0], label: 'Z' },
    groups[1],
    groups[2],
    groups[3],
    groups[4],
  ]

  assert.throws(
    () => validateLockedDraw(badGroups, teams),
    /Invalid group label: Z/,
  )
})

test('generateGroupMatches creates 3 matches per group (15 total)', () => {
  const teams = makeTeams()
  const { groups: previewGroups } = generateDraw(teams, 555)

  // Simulate locked groups with IDs
  const groups = previewGroups.map((g, i) => ({
    id: `group-${g.label}`,
    label: g.label,
  }))

  const groupMembers = new Map<string, string[]>()
  for (const g of previewGroups) {
    groupMembers.set(`group-${g.label}`, [
      g.level1TeamId,
      g.level2TeamId,
      g.level3TeamId,
    ])
  }

  const matches = generateGroupMatches(groups, groupMembers)

  assert.equal(matches.length, 15)

  // 3 matches per group
  for (const group of groups) {
    const groupMatches = matches.filter((m) => m.groupId === group.id)
    assert.equal(groupMatches.length, 3)

    // Should be round-robin: (1,2), (2,3), (1,3)
    const previewGroup = previewGroups.find((pg) => pg.label === group.label)!
    const pairs = groupMatches.map((m) =>
      [m.teamAId, m.teamBId].sort().join(','),
    )
    const expectedPairs = [
      [previewGroup.level1TeamId, previewGroup.level2TeamId].sort().join(','),
      [previewGroup.level2TeamId, previewGroup.level3TeamId].sort().join(','),
      [previewGroup.level1TeamId, previewGroup.level3TeamId].sort().join(','),
    ].sort()
    assert.deepEqual(pairs.sort(), expectedPairs)
  }
})

test('checkBackToBack warns on same slot', () => {
  const existing = [
    { teamAId: 't1', teamBId: 't2', matchOrder: 5 },
    { teamAId: 't3', teamBId: 't4', matchOrder: 7 },
  ]

  assert.equal(
    checkBackToBack('t1', 5, existing),
    'This team already has a match in slot 5.',
  )
})

test('checkBackToBack warns on adjacent slot', () => {
  const existing = [
    { teamAId: 't1', teamBId: 't2', matchOrder: 5 },
  ]

  assert.equal(
    checkBackToBack('t1', 6, existing),
    'This team plays in adjacent slot 5 (back-to-back).',
  )
  assert.equal(
    checkBackToBack('t1', 4, existing),
    'This team plays in adjacent slot 5 (back-to-back).',
  )
})

test('checkBackToBack returns null when no conflict', () => {
  const existing = [
    { teamAId: 't1', teamBId: 't2', matchOrder: 5 },
  ]

  assert.equal(checkBackToBack('t1', 7, existing), null)
  assert.equal(checkBackToBack('t3', 5, existing), null)
})

test('checkBackToBack works for team in teamB position', () => {
  const existing = [
    { teamAId: 't2', teamBId: 't1', matchOrder: 3 },
  ]

  assert.equal(
    checkBackToBack('t1', 4, existing),
    'This team plays in adjacent slot 3 (back-to-back).',
  )
})