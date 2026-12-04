#!/usr/bin/env node
/**
 * Generates the fixed Phase 1 schedule and writes src/data/phase1Schedule.ts.
 *
 * Format: 40 teams -> 10 pods of 4, round-robin inside each pod -> 60 matches.
 * Each team plays exactly 3 matches. Each match is in one of 10 slots and on
 * one of the six dohyos, so every slot has six matches (one per dohyo).
 *
 * The team list is a snapshot of the 2026 competition database taken on
 * 2026-12-04. Re-run this script only if the team list changes.
 */

import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const outFile = join(here, '..', 'src', 'data', 'phase1Schedule.ts')

// Snapshot of the 40 registered teams, alphabetical by name.
const teams = [
  { id: '6c24963d-2e24-436f-9077-f816d43a2538', name: 'ANEMOX' },
  { id: 'df83436d-dbb8-4f65-b574-38a2f1125e71', name: 'AR-LAB' },
  { id: '975f0c96-db7d-4138-8b16-ee0fbddcb166', name: 'ASAR' },
  { id: '5ea64021-dd01-49c4-bea7-41eb5e423b7a', name: 'AUTONI-X' },
  { id: 'a3e9cdcd-dc40-4dc9-bc01-a984d490a552', name: 'AVENGERS' },
  { id: '89ec5d48-fac5-46c9-ba79-f939bb457b93', name: 'AVENGERS 2' },
  { id: '9fa0f77c-a4f8-4c62-817c-eaa4cca935c1', name: 'CHEWAYA' },
  { id: '486fabee-5d49-4000-a900-0f0e7ed6529c', name: 'CHISPA' },
  { id: 'a9e613a4-aedc-4ad3-99bc-1f14b6535d8a', name: 'DELTA' },
  { id: 'de15bc19-c1a2-4642-b4f4-939649d2cf59', name: 'DELTA-FET7A' },
  { id: '4afadb80-4334-4a2b-b8cf-dd4f8e637908', name: 'DJANGO' },
  { id: '4dd6d9d3-42d3-43e9-a997-6e67e278a6ed', name: 'ECHLON' },
  { id: 'b9492fa5-1e38-4b4b-b48a-11fa6361cbf0', name: 'EKLIKTIKA' },
  { id: '54966796-04af-4776-af67-0c0d5f47fdc2', name: 'ENPRT' },
  { id: '7d09301f-8229-4227-97ba-9ac75eba318f', name: 'FCT' },
  { id: 'b90464ac-fee5-4ca2-9e26-3bb72bcee29f', name: 'G33' },
  { id: '887b4c15-7b69-46e1-a799-40e35f21e9db', name: 'GLEX' },
  { id: '5ad8efda-8590-456b-846d-a0ba95d445eb', name: 'HAFOZLI9' },
  { id: '0ad0efc9-6d27-4852-a8ef-595247ca39dd', name: 'HAKUHOCHO' },
  { id: '4a6099d9-fe6c-4d55-b361-fb5186cd4efd', name: 'HIMEKA' },
  { id: '9fbf81a6-7e3e-40b2-b7a8-97421042be37', name: 'HRM-BOT' },
  { id: 'a92c44cf-1c5d-4371-9861-782359e90df1', name: 'IMTECH' },
  { id: 'eb2736b9-68f9-4bb5-a4ba-08471e43f936', name: 'KDR' },
  { id: '6bf6eda6-07da-447f-880a-a2b0322074bc', name: 'NEOXI' },
  { id: '197c23bf-6936-4a0c-8351-b0fa006127e0', name: 'NEXORA' },
  { id: '07266a36-d1bb-486f-b250-f21bd359b296', name: 'NICOLAS' },
  { id: 'af53a8fc-bc9b-42d3-9aa9-db94d9a1a0dc', name: 'NYQUIST' },
  { id: '248238e9-fbb5-483b-ad45-e96512ba4a4a', name: 'POLAR-BOT' },
  { id: 'f2a07b59-8ef6-44fe-b3ec-0ee8e0804bdd', name: 'PRISM' },
  { id: 'f72b3011-09e7-4e52-9eb0-40a26ac31712', name: 'PYC' },
  { id: '34dccbfc-8a80-4195-ad4a-c30cfe32a832', name: 'SI-BOT' },
  { id: '72a3a6fb-a740-48f8-ba6f-58d5d57d98ec', name: 'TECHBLOOM' },
  { id: '3fc96e87-6f03-4ac0-b2fd-f7f64c8b3774', name: 'THE-POWERPUFF-GIRLS' },
  { id: 'c1cdf04f-2349-43c1-afbc-e091cd5221f7', name: 'TITAN-X' },
  { id: 'e815c4af-6342-4719-8544-362ec6b455f7', name: 'TORNADO' },
  { id: 'a3a135d8-814c-4440-9aa2-a1d2d7e76321', name: 'TRIONYX' },
  { id: '1e0bad86-ee37-491a-b4d1-f34b6f7dfe4c', name: 'VIPERONYX' },
  { id: 'e4d5b85a-b75b-40bc-8b35-c5f00dfcb654', name: 'VYRK' },
  { id: '655274f4-8a4e-4996-a515-881b772bd1a6', name: 'WAMEEDH-TEAM' },
  { id: 'ed583a51-8d3a-494b-a4a5-75e8a3b35cbf', name: 'YOSO' },
]

if (teams.length !== 40) {
  throw new Error(`Expected 40 teams, got ${teams.length}`)
}

const pods = []
for (let i = 0; i < teams.length; i += 4) {
  pods.push(teams.slice(i, i + 4))
}

// Standard 4-team round-robin: three rounds, two matches per round.
function roundRobin4([a, b, c, d]) {
  return [
    [
      [a, d],
      [b, c],
    ],
    [
      [a, c],
      [d, b],
    ],
    [
      [a, b],
      [c, d],
    ],
  ]
}

const schedule = []
for (let podIndex = 0; podIndex < pods.length; podIndex += 1) {
  const rounds = roundRobin4(pods[podIndex])
  for (let round = 0; round < rounds.length; round += 1) {
    const slot = (podIndex + round) % 10
    for (const [teamA, teamB] of rounds[round]) {
      schedule.push({
        slot,
        pod: podIndex + 1,
        teamAId: teamA.id,
        teamAName: teamA.name,
        teamBId: teamB.id,
        teamBName: teamB.name,
      })
    }
  }
}

// Every slot must have exactly six matches: assign one dohyo per match.
const bySlot = new Map()
for (const match of schedule) {
  const list = bySlot.get(match.slot) ?? []
  list.push(match)
  bySlot.set(match.slot, list)
}

for (const [slot, list] of bySlot) {
  list.sort((left, right) => {
    if (left.pod !== right.pod) return left.pod - right.pod
    return left.teamAName.localeCompare(right.teamAName)
  })
  if (list.length !== 6) {
    throw new Error(`Slot ${slot} has ${list.length} matches; expected 6`)
  }
  list.forEach((match, index) => {
    match.arenaNumber = index + 1
  })
}

schedule.sort((left, right) => {
  if (left.slot !== right.slot) return left.slot - right.slot
  return left.arenaNumber - right.arenaNumber
})

// Sanity checks: 60 matches, each team exactly 3, no team twice in a slot.
const teamCounts = new Map()
const slotTeams = new Map()
for (const match of schedule) {
  for (const teamId of [match.teamAId, match.teamBId]) {
    teamCounts.set(teamId, (teamCounts.get(teamId) ?? 0) + 1)

    const slotSet = slotTeams.get(match.slot) ?? new Set()
    if (slotSet.has(teamId)) {
      throw new Error(`Team ${teamId} appears twice in slot ${match.slot}`)
    }
    slotSet.add(teamId)
    slotTeams.set(match.slot, slotSet)
  }
}

for (const team of teams) {
  const count = teamCounts.get(team.id) ?? 0
  if (count !== 3) {
    throw new Error(`${team.name} has ${count} matches; expected 3`)
  }
}

if (schedule.length !== 60) {
  throw new Error(`Expected 60 matches, got ${schedule.length}`)
}

const quote = (value) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`

const rows = schedule
  .map(
    (match) => `  {
    slot: ${match.slot},
    arenaNumber: ${match.arenaNumber},
    pod: ${match.pod},
    teamAId: '${match.teamAId}',
    teamAName: ${quote(match.teamAName)},
    teamBId: '${match.teamBId}',
    teamBName: ${quote(match.teamBName)},
  },`,
  )
  .join('\n')

const content = `/**
 * Fixed Phase 1 schedule for the 2026 competition.
 *
 * Generated from the 40 registered teams: 10 pods of 4, round-robin inside
 * each pod, so each team plays exactly 3 matches. There are 10 time slots and
 * six matches per slot, one on each dohyo.
 *
 * This file is static on purpose. The admin matches page reads it directly and
 * never waits on the database. The same data was seeded into public.matches.
 */

export type Phase1ScheduleMatch = {
  slot: number
  arenaNumber: number
  pod: number
  teamAId: string
  teamAName: string
  teamBId: string
  teamBName: string
}

export const PHASE1_SCHEDULE: Phase1ScheduleMatch[] = [
${rows}
]

export const PHASE1_TEAM_COUNT: number = 40
export const PHASE1_MATCH_COUNT: number = ${schedule.length}
export const PHASE1_SLOT_COUNT: number = 10
`

writeFileSync(outFile, content, 'utf8')
console.log(`Wrote ${schedule.length} matches (${teams.length} teams) to ${outFile}`)
