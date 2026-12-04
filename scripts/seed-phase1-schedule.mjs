#!/usr/bin/env node
/**
 * Seeds the fixed Phase 1 schedule from src/data/phase1Schedule.ts into the
 * public.matches table.
 *
 * Required environment variables:
 *   SUPABASE_URL (or VITE_SUPABASE_URL)
 *   SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY)
 *   ADMIN_EMAIL
 *   ADMIN_PASSWORD
 *
 * The script refuses to run if Phase 1 already has matches, so it can never
 * duplicate an existing schedule. It does not delete anything.
 *
 * Usage:
 *   node scripts/seed-phase1-schedule.mjs
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import {
  PHASE1_MATCH_COUNT,
  PHASE1_SCHEDULE,
} from '../src/data/phase1Schedule.ts'

function loadDotEnv() {
  const here = dirname(fileURLToPath(import.meta.url))
  const path = join(here, '..', '.env')

  let text
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const equals = trimmed.indexOf('=')
    if (equals === -1) continue

    const key = trimmed.slice(0, equals).trim()
    const value = trimmed.slice(equals + 1).trim()

    if (!(key in process.env)) process.env[key] = value
  }
}

loadDotEnv()

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
const anonKey =
  process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY
const email = process.env.ADMIN_EMAIL
const password = process.env.ADMIN_PASSWORD

if (!url || !anonKey || !email || !password) {
  console.error(
    'Missing SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL, or ADMIN_PASSWORD.',
  )
  process.exit(1)
}

const supabase = createClient(url, anonKey)

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

async function main() {
  const { data: auth, error: authError } =
    await supabase.auth.signInWithPassword({ email, password })

  if (authError || !auth.user) {
    fail(`Admin sign-in failed: ${authError?.message ?? 'no user returned'}`)
  }

  const { data: phase, error: phaseError } = await supabase
    .from('phases')
    .select('id')
    .eq('key', 'phase_1')
    .single()

  if (phaseError || !phase) {
    fail(`Phase 1 not found: ${phaseError?.message ?? 'no row'}`)
  }

  const { data: existing, error: existingError } = await supabase
    .from('matches')
    .select('id')
    .eq('phase_id', phase.id)
    .limit(1)

  if (existingError) fail(`Could not read existing matches: ${existingError.message}`)
  if ((existing ?? []).length > 0) {
    fail(
      'Phase 1 already has matches. Refusing to duplicate the schedule. Delete them first if you really want to reseed.',
    )
  }

  const { data: arenas, error: arenaError } = await supabase
    .from('arenas')
    .select('id, number')
    .order('number')

  if (arenaError || !arenas) {
    fail(`Could not load arenas: ${arenaError?.message ?? 'no rows'}`)
  }

  const arenaByNumber = new Map(arenas.map((arena) => [arena.number, arena.id]))

  const rows = PHASE1_SCHEDULE.map((match) => {
    const arenaId = arenaByNumber.get(match.arenaNumber)
    if (!arenaId) {
      fail(`Arena ${match.arenaNumber} is missing from the database.`)
    }

    return {
      phase_id: phase.id,
      stage: 'Phase 1',
      team_a_id: match.teamAId,
      team_b_id: match.teamBId,
      arena_id: arenaId,
      match_order: match.slot,
      match_type: 'normal',
      round_format: 3,
      status: 'scheduled',
    }
  })

  if (rows.length !== PHASE1_MATCH_COUNT) {
    fail(`Schedule has ${rows.length} rows; expected ${PHASE1_MATCH_COUNT}.`)
  }

  const batchSize = 30
  for (let index = 0; index < rows.length; index += batchSize) {
    const batch = rows.slice(index, index + batchSize)
    const { error } = await supabase.from('matches').insert(batch)
    if (error) fail(`Insert failed for rows ${index + 1}-${index + batch.length}: ${error.message}`)
    console.log(`Inserted ${index + batch.length}/${rows.length}`)
  }

  const { data: created, error: verifyError } = await supabase
    .from('matches')
    .select('id, team_a_id, team_b_id, arena_id, match_order')
    .eq('phase_id', phase.id)

  if (verifyError || !created) {
    fail(`Verification failed: ${verifyError?.message ?? 'no rows'}`)
  }

  if (created.length !== PHASE1_MATCH_COUNT) {
    fail(`Expected ${PHASE1_MATCH_COUNT} matches after insert, found ${created.length}.`)
  }

  const teamCounts = new Map()
  const slotCounts = new Map()
  for (const match of created) {
    if (!match.arena_id) fail(`Match ${match.id} has no arena.`)
    for (const teamId of [match.team_a_id, match.team_b_id]) {
      teamCounts.set(teamId, (teamCounts.get(teamId) ?? 0) + 1)
    }
    slotCounts.set(match.match_order, (slotCounts.get(match.match_order) ?? 0) + 1)
  }

  for (const [teamId, count] of teamCounts) {
    if (count !== 3) fail(`Team ${teamId} has ${count} matches; expected 3.`)
  }

  for (const [slot, count] of slotCounts) {
    if (count !== 6) fail(`Slot ${slot} has ${count} matches; expected 6.`)
  }

  console.log(
    `✓ Seeded ${created.length} Phase 1 matches: ${teamCounts.size} teams, 3 each, ${slotCounts.size} slots of 6.`,
  )
  console.log(`Signed in as ${auth.user.email ?? auth.user.id}.`)
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error))
})
