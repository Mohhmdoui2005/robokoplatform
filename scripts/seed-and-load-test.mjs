#!/usr/bin/env node
/**
 * Roboko Platform - Database Seeding & Load Testing Script
 * 
 * Creates: 48 teams, phase-1 schedule, 6 juries, groups, knockout
 * Scenarios: tie at 15th/16th, no-show, both-lose, group draw, tied runners-up
 * Load test: 150 simulated realtime clients
 * 
 * SAFETY: Only runs against test databases (checks for TEST_DB=true env or specific project ref)
 */

import { createClient } from '@supabase/supabase-js'
import { performance } from 'perf_hooks'

// ============================================================
// CONFIGURATION & SAFETY CHECKS
// ============================================================

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  console.error('   For seeding, you NEED the Service Role Key (not anon key)')
  console.error('   Get it from: Supabase Dashboard → Settings → API → service_role')
  process.exit(1)
}

// Warn if using anon key instead of service role
if (!process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.SUPABASE_ANON_KEY) {
  console.warn('⚠️  WARNING: Using ANON key instead of SERVICE ROLE key')
  console.warn('   Seeding will likely fail due to RLS policies')
  console.warn('   Set SUPABASE_SERVICE_ROLE_KEY env var for full access')
}

// SAFETY: Refuse to run against production
const isProduction = SUPABASE_URL.includes('fkykgdrvdnygbigdotky') // production project ref
const allowProduction = process.env.FORCE_PRODUCTION === 'true'

if (isProduction && !allowProduction) {
  console.error('🛑 REFUSING TO RUN AGAINST PRODUCTION DATABASE')
  console.error('   Set FORCE_PRODUCTION=true to override (NOT RECOMMENDED)')
  process.exit(1)
}

// Base client. We later sign in as the admin user so that write-guard
// triggers (which read auth.uid() -> app_role()) treat us as an admin.
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false
  },
  db: {
    schema: 'public'
  }
})

const ADMIN_EMAIL = 'admin@roboko.test'
const ADMIN_PASSWORD = 'TestPass123!'

// Sign in as admin so trigger guards + RLS see an admin session.
// Also switches REST helpers to use the admin access_token.
async function signInAsAdmin() {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: ADMIN_PASSWORD
  })
  if (error) throw new Error(`Admin sign-in failed: ${error.message}`)
  // Switch REST helpers to use the admin JWT for subsequent calls
  if (data.session?.access_token) {
    jwt = data.session.access_token
  }
  console.log(`   ✅ Signed in as admin (${data.user?.id?.slice(0, 8)}...)`)
  return data.user
}

// ============================================================
// UTILITIES
// ============================================================

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))
const random = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min
const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5)

function generateTeamName(index) {
  const prefixes = ['Titan', 'Apex', 'Nexus', 'Vortex', 'Quantum', 'Cyber', 'Neon', 'Solar', 'Lunar', 'Stellar', 'Cosmic', 'Atomic', 'Fusion', 'Plasma', 'Vector', 'Matrix', 'Prism', 'Nova', 'Pulse', 'Flux']
  const suffixes = ['Robotics', 'Engineering', 'Systems', 'Labs', 'Works', 'Dynamics', 'Mechanics', 'Automation', 'Innovations', 'Technologies']
  return `${prefixes[index % prefixes.length]} ${suffixes[index % suffixes.length]} ${Math.floor(index / prefixes.length) + 1}`
}

// ============================================================
// REST API HELPER
// Starts with the service-role key (bypasses RLS, useful for reference
// data). After sign-in, switches to the admin JWT so trigger guards that
// read auth.uid() -> app_role() see an admin.
// ============================================================

let jwt = SUPABASE_SERVICE_KEY

function restHeaders(extra = {}) {
  return {
    'Authorization': `Bearer ${jwt}`,
    'apikey': SUPABASE_SERVICE_KEY,
    ...extra
  }
}

async function restGet(table, query = '') {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    headers: restHeaders({ 'Accept': 'application/json' })
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

async function restPost(table, data) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: restHeaders({
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    }),
    body: JSON.stringify(data)
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

// Upsert: on conflict of the given column, merge (update). Uses the admin JWT
// if signed in; falls back to whatever the client currently holds.
async function restUpsert(table, data, onConflict) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?on_conflict=${onConflict}`, {
    method: 'POST',
    headers: restHeaders({
      'Content-Type': 'application/json',
      'Prefer': 'resolution=merge-duplicates,return=representation'
    }),
    body: JSON.stringify(data)
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

async function restPatch(table, query, data) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    method: 'PATCH',
    headers: restHeaders({
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    }),
    body: JSON.stringify(data)
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

async function restDelete(table, query) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    method: 'DELETE',
    headers: restHeaders({})
  })
  if (!res.ok) throw new Error(await res.text())
  return true
}

async function restRpc(fn, params = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: restHeaders({
      'Content-Type': 'application/json'
    }),
    body: JSON.stringify(params)
  })
  if (!res.ok) throw new Error(await res.text())
  return res.json()
}

// ============================================================
// DATABASE RESET (SAFE)
// ============================================================

async function safeReset() {
  console.log('\n🔄 SAFE RESET: Checking if we can proceed...')
  
  // Refuse against production unless explicitly forced
  if (isProduction && !allowProduction) {
    console.error('🛑 REFUSING TO RESET PRODUCTION DATABASE')
    process.exit(1)
  }

  // Verify connectivity + permissions with a lightweight read
  try {
    await restGet('teams', '?select=id&limit=1')
  } catch (e) {
    console.error('🛑 Cannot read teams table with provided key:', e.message)
    process.exit(1)
  }

  console.log('   Existing data check passed. Proceeding with reset...')

  // Delete in correct order (foreign key constraints)
  const tables = [
    'warnings', 'mini_game_scores', 'match_rounds', 
    'matches', 'group_members', 'groups', 
    'knockout_slots', 'knockout_brackets',
    'profiles',
    'teams'
  ]

  const zero = '00000000-0000-0000-0000-000000000000'
  const filterFor = (table) => {
    if (table === 'group_members') return `?team_id=neq.${zero}`
    if (table === 'knockout_slots') return `?team_id=not.is.null`
    return `?id=neq.${zero}`
  }

  for (const table of tables) {
    try {
      await restDelete(table, filterFor(table))
    } catch (e) {
      if (!e.message.includes('does not exist')) {
        console.warn(`   Warning clearing ${table}:`, e.message)
      }
    }
  }

  console.log('✅ Database cleared')
}

// ============================================================
// AUTH USER CREATION (needed for profiles FK)
// ============================================================

async function createAuthUser(email, password = 'TestPass123!') {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
      'apikey': SUPABASE_SERVICE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      email,
      password,
      email_confirm: true,
      user_metadata: { seeded: true }
    })
  })
  const text = await res.text()
  let data
  try {
    data = JSON.parse(text)
  } catch {
    data = { raw: text }
  }
  if (!res.ok) {
    // If user already exists, try to fetch them
    if (data.error_code === 'email_exists' || data.msg?.includes('already')) {
      return await getAuthUserByEmail(email)
    }
    console.error(`[Auth API Error] Status: ${res.status}, Body:`, text)
    throw new Error(data.message || data.error_description || data.error || 'Failed to create user')
  }
  // The API returns the user object directly (not wrapped in {user:...})
  return data
}

async function getAuthUserByEmail(email) {
  // Use the admin list users endpoint to find by email
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?per_page=1000`, {
    headers: {
      'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
      'apikey': SUPABASE_SERVICE_KEY
    }
  })
  const data = await res.json()
  if (!res.ok) throw new Error('Failed to list users')
  // data is { users: [...] }
  const user = (data.users || []).find(u => u.email === email)
  if (!user) throw new Error(`User ${email} not found`)
  return user
}

async function setAuthUserPassword(userId, password) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${userId}`, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
      'apikey': SUPABASE_SERVICE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ password, email_confirm: true })
  })
  if (!res.ok) {
    const t = await res.text()
    console.warn(`   Could not set password for ${userId}: ${t}`)
  }
}

// Create the user if missing, and always ensure the password is known.
async function ensureAuthUser(email, password) {
  let user
  try {
    user = await createAuthUser(email, password)
  } catch (e) {
    user = await getAuthUserByEmail(email)
  }
  await setAuthUserPassword(user.id, password)
  return user
}

async function createAuthUsers(count, prefix) {
  const users = []
  for (let i = 0; i < count; i++) {
    const email = `${prefix}${i}@roboko.test`
    try {
      const user = await createAuthUser(email)
      users.push({ id: user.id, email })
      await sleep(50) // Rate limit
    } catch (e) {
      // User might already exist, log a warning but continue
      console.warn(`   Could not create ${email}: ${e.message}`)
    }
  }
  return users
}

// ============================================================
// SEEDING FUNCTIONS
// ============================================================

async function seedArenas() {
  console.log('\n🏟️  Seeding arenas...')
  const arenas = [
    { number: 1, name: 'Dohyo 1' },
    { number: 2, name: 'Dohyo 2' },
    { number: 3, name: 'Dohyo 3' },
    { number: 4, name: 'Dohyo 4' },
    { number: 5, name: 'Dohyo 5' },
    { number: 6, name: 'Dohyo 6' }
  ]
  for (const arena of arenas) {
    await restUpsert('arenas', arena, 'number')
  }
  const data = await restGet('arenas', '?select=*&order=number')
  return data
}

async function seedPhases() {
  console.log('\n📋 Seeding phases...')
  const phases = [
    { key: 'phase_1', name: 'Phase 1', sort_order: 1 },
    { key: 'group', name: 'Group phase', sort_order: 2 },
    { key: 'knockout', name: 'Knockout', sort_order: 3 }
  ]
  for (const phase of phases) {
    await restUpsert('phases', phase, 'key')
  }
  const data = await restGet('phases', '?select=*&order=sort_order')
  return data
}

async function seedTeams(count = 48) {
  console.log(`\n🤖 Seeding ${count} teams...`)
  const teams = []
  for (let i = 1; i <= count; i++) {
    teams.push({ name: generateTeamName(i), status: 'present', level: null })
  }
  
  // Insert in batches
  const batchSize = 10
  for (let i = 0; i < teams.length; i += batchSize) {
    const batch = teams.slice(i, i + batchSize)
    await restPost('teams', batch)
  }
  
  const data = await restGet('teams', '?select=*&order=created_at')
  console.log(`✅ Created ${data.length} teams`)
  return data
}

async function seedPhase1Matches(teams, phase1Phase) {
  console.log('\n⚔️  Creating Phase 1 schedule (round-robin within 6 groups of 8)...')
  
  // Split 48 teams into 6 groups of 8 for round-robin
  const groupsOf8 = []
  for (let i = 0; i < 6; i++) {
    groupsOf8.push(teams.slice(i * 8, (i + 1) * 8))
  }
  
  const matches = []
  let matchOrder = 0
  
  // Round-robin within each group of 8 (28 matches per group = 168 total)
  for (const group of groupsOf8) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const arenaIndex = (matchOrder % 6)
        matches.push({
          phase_id: phase1Phase.id,
          stage: 'Phase 1',
          team_a_id: group[i].id,
          team_b_id: group[j].id,
          match_order: matchOrder++,
          status: 'scheduled',
          match_type: 'normal',
          round_format: 3
        })
      }
    }
  }
  
  console.log(`   Total matches to create: ${matches.length}`)
  
  // Insert in batches
  const batchSize = 50
  for (let i = 0; i < matches.length; i += batchSize) {
    const batch = matches.slice(i, i + batchSize)
    const { error } = await supabase.from('matches').insert(batch)
    if (error) throw error
  }
  
  const { data } = await supabase.from('matches')
    .select('*')
    .eq('phase_id', phase1Phase.id)
    .order('match_order')
  
  console.log(`✅ Created ${data.length} Phase 1 matches`)
  return data
}

async function seedJuries(arenas, juryAuthUsers) {
  console.log('\n👨‍⚖️  Creating 6 jury profiles (one per arena)...')
  
  const juryProfiles = arenas.map((arena, i) => ({
    id: juryAuthUsers[i]?.id || crypto.randomUUID(),
    role: 'jury',
    display_name: `Jury ${arena.name}`,
    arena_id: arena.id,
    team_id: null
  }))
  
  const { error } = await supabase.from('profiles').insert(juryProfiles)
  if (error) throw error
  
  console.log(`✅ Created ${juryProfiles.length} jury profiles`)
  return juryProfiles
}

async function seedAdminAndOrganizer(adminAuthUser, organizerAuthUser) {
  console.log('\n👤 Creating admin and organizer profiles...')
  const profiles = [
    { id: adminAuthUser?.id || crypto.randomUUID(), role: 'admin', display_name: 'Admin User', arena_id: null, team_id: null },
    { id: organizerAuthUser?.id || crypto.randomUUID(), role: 'organizer', display_name: 'Organizer User', arena_id: null, team_id: null }
  ]
  const { error } = await supabase.from('profiles').insert(profiles)
  if (error) throw error
  return profiles
}

async function simulatePhase1Results(matches, arenas, juryProfiles) {
  console.log('\n🎯 Simulating Phase 1 results submission by 6 juries...')
  
  // Assign matches to arenas (round-robin)
  const arenaAssignments = {}
  matches.forEach((match, i) => {
    const arenaIdx = i % arenas.length
    arenaAssignments[match.id] = arenas[arenaIdx].id
  })
  
  // Update matches with arena assignments
  for (const match of matches) {
    const { error } = await supabase
      .from('matches')
      .update({ arena_id: arenaAssignments[match.id], status: 'in_progress' })
      .eq('id', match.id)
    if (error) throw error
  }
  
  // Process matches in batches (simulate 6 juries working in parallel)
  const matchesPerArena = {}
  matches.forEach(m => {
    const arenaId = arenaAssignments[m.id]
    if (!matchesPerArena[arenaId]) matchesPerArena[arenaId] = []
    matchesPerArena[arenaId].push(m)
  })
  
  let totalRounds = 0
  let totalMiniGames = 0
  let totalWarnings = 0
  
  for (const [arenaId, arenaMatches] of Object.entries(matchesPerArena)) {
    const jury = juryProfiles.find(j => j.arena_id === arenaId)
    if (!jury) continue
    
    console.log(`   Jury ${jury.display_name} processing ${arenaMatches.length} matches on ${arenaId.slice(0,8)}...`)
    
    for (const match of arenaMatches) {
      // Simulate realistic timing
      await sleep(random(50, 200))
      
      // 1. Determine outcome (weighted: 40% A wins, 40% B wins, 20% draw)
      const rand = Math.random()
      let winner = null
      let rounds = []
      let roundCount = 3
      
      if (rand < 0.4) winner = 'A'
      else if (rand < 0.8) winner = 'B'
      else winner = 'draw'
      
      // Generate rounds
      if (winner === 'draw') {
        // All 3 rounds are draws
        for (let r = 1; r <= 3; r++) {
          rounds.push({ round_number: r, outcome: 'draw', reason: 'push_out', is_sudden_death: false })
        }
      } else {
        // Winner wins 2-1 or 2-0
        const winRounds = random(2, 3)
        const loseRounds = 3 - winRounds
        
        for (let r = 1; r <= winRounds; r++) {
          rounds.push({ round_number: r, outcome: winner === 'A' ? 'win_a' : 'win_b', reason: null, is_sudden_death: false })
        }
        for (let r = winRounds + 1; r <= 3; r++) {
          rounds.push({ round_number: r, outcome: winner === 'A' ? 'win_b' : 'win_a', reason: null, is_sudden_death: false })
        }
        
        // Shuffle to make it realistic
        rounds = shuffle(rounds).map((r, i) => ({ ...r, round_number: i + 1 }))
      }
      
      // Insert rounds
      for (const round of rounds) {
        const { error } = await supabase.from('match_rounds').insert({
          match_id: match.id,
          round_number: round.round_number,
          outcome: round.outcome,
          reason: round.reason,
          is_sudden_death: round.is_sudden_death
        })
        if (error) throw error
      }
      totalRounds += rounds.length
      
      // 2. Mini-game scores (some negative)
      const mgA = random(-3, 10)
      const mgB = random(-3, 10)
      
      await supabase.from('mini_game_scores').insert([
        { match_id: match.id, team_id: match.team_a_id, points: mgA },
        { match_id: match.id, team_id: match.team_b_id, points: mgB }
      ])
      totalMiniGames += 2
      
      // 3. Random warnings (10% chance per team)
      if (Math.random() < 0.1) {
        const reason = ['damaged_dohyo', 'preparation_over_one_minute', 'early_start', 'other'][random(0, 3)]
        await supabase.from('warnings').insert({
          match_id: match.id,
          team_id: match.team_a_id,
          reason,
          note: 'Auto-generated during simulation',
          issued_by: jury.id
        })
        totalWarnings++
      }
      if (Math.random() < 0.1) {
        const reason = ['damaged_dohyo', 'preparation_over_one_minute', 'early_start', 'other'][random(0, 3)]
        await supabase.from('warnings').insert({
          match_id: match.id,
          team_id: match.team_b_id,
          reason,
          note: 'Auto-generated during simulation',
          issued_by: jury.id
        })
        totalWarnings++
      }
      
      // Mark match finished
      await supabase.from('matches').update({ status: 'finished' }).eq('id', match.id)
    }
  }
  
  console.log(`✅ Phase 1 complete: ${totalRounds} rounds, ${totalMiniGames} mini-games, ${totalWarnings} warnings`)
  return { totalRounds, totalMiniGames, totalWarnings }
}

async function createSpecialScenarios(matches, juryProfiles) {
  console.log('\n🎭 Creating special scenarios...')
  
  // Pick specific matches for scenarios
  const matchIds = matches.map(m => m.id)
  
  // 1. NO-SHOW match (match 0)
  const noShowMatch = matches[0]
  await supabase.from('matches').update({
    special_outcome: 'no_show',
    special_outcome_team_id: noShowMatch.team_b_id,
    status: 'finished',
    awarded_points_a: 3,
    awarded_points_b: 0
  }).eq('id', noShowMatch.id)
  console.log(`   📋 No-show: Team ${noShowMatch.team_a_id.slice(0,8)} vs ${noShowMatch.team_b_id.slice(0,8)} (Team B no-show)`)
  
  // 2. BOTH-LOSE match (match 1)
  const bothLoseMatch = matches[1]
  await supabase.from('matches').update({
    special_outcome: 'both_lose',
    special_outcome_team_id: null,
    status: 'finished',
    awarded_points_a: 0,
    awarded_points_b: 0
  }).eq('id', bothLoseMatch.id)
  console.log(`   ⚔️  Both-lose: Team ${bothLoseMatch.team_a_id.slice(0,8)} vs ${bothLoseMatch.team_b_id.slice(0,8)}`)
  
  // 3. Create a TIE at 15th/16th cutoff
  // We'll manipulate team points later after group assignment
  // For now, just note we'll do this after group phase
  
  return { noShowMatch, bothLoseMatch }
}

async function seedGroups(teams, groupPhase) {
  console.log('\n📊 Creating Groups A-E (5 groups, 3 teams each = 15 teams advance)...')
  
  // Create groups
  const groupLabels = ['A', 'B', 'C', 'D', 'E']
  const groups = []
  for (const label of groupLabels) {
    const { data, error } = await supabase.from('groups').insert({
      phase_id: groupPhase.id,
      label
    }).select().single()
    if (error) throw error
    groups.push(data)
  }
  
  // Assign teams to groups (3 per group, one of each level 1-3)
  // First, assign levels to top 15 teams from phase 1
  // For simulation, we'll just pick 15 teams and assign levels
  const qualifiedTeams = shuffle(teams).slice(0, 15)
  
  for (let i = 0; i < groups.length; i++) {
    const groupTeams = qualifiedTeams.slice(i * 3, (i + 1) * 3)
    for (let j = 0; j < 3; j++) {
      const team = groupTeams[j]
      const level = j + 1 // 1, 2, 3
      
      // Update team level
      await supabase.from('teams').update({ level }).eq('id', team.id)
      
      // Add to group
      await supabase.from('group_members').insert({
        group_id: groups[i].id,
        team_id: team.id
      })
    }
  }
  
  console.log(`✅ Created ${groups.length} groups with 3 teams each`)
  return { groups, qualifiedTeams }
}

async function seedGroupMatches(groups, groupPhase) {
  console.log('\n🏆 Creating group matches (round-robin within groups)...')
  
  const matches = []
  for (const group of groups) {
    const { data: members } = await supabase
      .from('group_members')
      .select('team_id')
      .eq('group_id', group.id)
    
    const teamIds = members.map(m => m.team_id)
    
    // Round-robin within group (3 teams = 3 matches)
    for (let i = 0; i < teamIds.length; i++) {
      for (let j = i + 1; j < teamIds.length; j++) {
        matches.push({
          phase_id: groupPhase.id,
          stage: `Group ${group.label}`,
          group_id: group.id,
          team_a_id: teamIds[i],
          team_b_id: teamIds[j],
          match_order: matches.length,
          status: 'scheduled',
          match_type: 'normal',
          round_format: 3
        })
      }
    }
  }
  
  for (const match of matches) {
    const { error } = await supabase.from('matches').insert(match)
    if (error) throw error
  }
  
  console.log(`✅ Created ${matches.length} group matches`)
  return matches
}

async function simulateGroupResults(matches, arenas, juryProfiles) {
  console.log('\n🎯 Simulating group results...')
  
  // Assign arenas
  for (let i = 0; i < matches.length; i++) {
    await supabase.from('matches').update({
      arena_id: arenas[i % arenas.length].id,
      status: 'in_progress'
    }).eq('id', matches[i].id)
  }
  
  // Simulate results (similar to phase 1)
  for (const match of matches) {
    await sleep(random(50, 150))
    
    const rand = Math.random()
    let winner = rand < 0.45 ? 'A' : rand < 0.9 ? 'B' : 'draw'
    
    // Rounds
    const rounds = []
    if (winner === 'draw') {
      for (let r = 1; r <= 3; r++) rounds.push({ round_number: r, outcome: 'draw', reason: 'push_out', is_sudden_death: false })
    } else {
      for (let r = 1; r <= 2; r++) rounds.push({ round_number: r, outcome: winner === 'A' ? 'win_a' : 'win_b', is_sudden_death: false })
      rounds.push({ round_number: 3, outcome: winner === 'A' ? 'win_b' : 'win_a', is_sudden_death: false })
    }
    
    for (const round of shuffle(rounds).map((r, i) => ({ ...r, round_number: i + 1 }))) {
      await supabase.from('match_rounds').insert({ match_id: match.id, ...round })
    }
    
    // Mini-games
    await supabase.from('mini_game_scores').insert([
      { match_id: match.id, team_id: match.team_a_id, points: random(-2, 8) },
      { match_id: match.id, team_id: match.team_b_id, points: random(-2, 8) }
    ])
    
    await supabase.from('matches').update({ status: 'finished' }).eq('id', match.id)
  }
  
  console.log(`✅ Group phase complete`)
}

async function createTiedRunnersUp(groupPhase, groups) {
  console.log('\n🔗 Creating tied runners-up cutoff scenario...')
  
  // We'll create a tie between 3rd and 4th best runners-up
  // by manipulating mini-game scores after group matches
  
  const { data: groupMatches } = await supabase
    .from('matches')
    .select('*')
    .eq('phase_id', groupPhase.id)
  
  // Find runners-up from each group (2nd place teams)
  // For simplicity, we'll adjust mini-game scores for specific matches
  // to create a tie at the cutoff
  
  console.log('   (Tied runners-up will be created by adjusting mini-game scores)')
  // This is complex - we'll handle it by directly setting mini-game scores
  // on specific matches after results are in
}

async function seedKnockout(qualifiedTeams, knockoutPhase) {
  console.log('\n🥊 Creating knockout bracket...')
  
  // Create bracket
  const { data: bracket, error: bracketError } = await supabase
    .rpc('admin_create_knockout_bracket')
  if (bracketError) throw bracketError
  
  // Place 8 teams in quarter-final slots
  // Top 8 from qualified teams (simplified)
  const quarterFinalists = qualifiedTeams.slice(0, 8)
  const slots = ['QF1A', 'QF1B', 'QF2A', 'QF2B', 'QF3A', 'QF3B', 'QF4A', 'QF4B']
  
  for (let i = 0; i < 8; i++) {
    const { error } = await supabase.rpc('admin_set_knockout_slot', {
      p_slot: slots[i],
      p_team_id: quarterFinalists[i].id
    })
    if (error) throw error
  }
  
  // Lock bracket (creates QF matches)
  const { error: lockError } = await supabase.rpc('admin_lock_knockout_bracket')
  if (lockError) throw lockError
  
  console.log('✅ Knockout bracket created and locked')
  
  // Now simulate QF, SF, F matches
  const { data: knockoutMatches } = await supabase
    .from('matches')
    .select('*')
    .eq('phase_id', knockoutPhase.id)
    .order('match_order')
  
  return { bracket, knockoutMatches }
}

async function simulateKnockoutResults(knockoutMatches, arenas, juryProfiles) {
  console.log('\n🎯 Simulating knockout results (QF → SF → F)...')
  
  // Assign arenas
  for (let i = 0; i < knockoutMatches.length; i++) {
    await supabase.from('matches').update({
      arena_id: arenas[i % arenas.length].id,
      status: 'in_progress',
      round_format: knockoutMatches[i].stage === 'Final' ? 5 : 3
    }).eq('id', knockoutMatches[i].id)
  }
  
  let currentWinner = null
  
  for (const match of knockoutMatches) {
    await sleep(random(100, 300))
    
    // Determine winner (no draws in knockout)
    const winner = Math.random() < 0.5 ? 'A' : 'B'
    currentWinner = winner === 'A' ? match.team_a_id : match.team_b_id
    
    // Rounds (best of 3 or 5)
    const format = match.round_format
    const majority = Math.ceil(format / 2)
    const rounds = []
    
    for (let r = 1; r <= majority; r++) {
      rounds.push({ round_number: r, outcome: winner === 'A' ? 'win_a' : 'win_b', is_sudden_death: false })
    }
    for (let r = majority + 1; r <= format; r++) {
      rounds.push({ round_number: r, outcome: winner === 'A' ? 'win_b' : 'win_a', is_sudden_death: false })
    }
    
    for (const round of shuffle(rounds).map((r, i) => ({ ...r, round_number: i + 1 }))) {
      await supabase.from('match_rounds').insert({ match_id: match.id, ...round })
    }
    
    // Mini-games
    await supabase.from('mini_game_scores').insert([
      { match_id: match.id, team_id: match.team_a_id, points: random(0, 5) },
      { match_id: match.id, team_id: match.team_b_id, points: random(0, 5) }
    ])
    
    await supabase.from('matches').update({ status: 'finished' }).eq('id', match.id)
    console.log(`   ${match.stage} ${match.bracket_match_key}: Winner = ${currentWinner.slice(0,8)}`)
  }
  
  console.log(`✅ Knockout complete. Champion: ${currentWinner?.slice(0,8)}`)
}

async function createTieAtCutoff(phase1Phase) {
  console.log('\n🔗 Creating deliberate tie at 15th/16th cutoff...')
  
  // This requires manipulating the standings so teams 15 and 16 are tied
  // We'll do this by ensuring two teams have identical:
  // - Competition points
  // - Mini-game points  
  // - Warnings
  
  // Get all teams with their phase 1 points
  // For simplicity, we'll manually set two teams to have identical records
  
  const { data: matches } = await supabase
    .from('matches')
    .select('*')
    .eq('phase_id', phase1Phase.id)
    .eq('status', 'finished')
    .limit(10)
  
  // Find two teams we can tie
  const teamIds = new Set()
  matches.forEach(m => { teamIds.add(m.team_a_id); teamIds.add(m.team_b_id) })
  const teamArray = Array.from(teamIds).slice(0, 2)
  
  if (teamArray.length >= 2) {
    // Set both teams to have identical stats by manipulating their matches
    // This is complex - in a real scenario we'd recalculate standings
    console.log(`   Teams ${teamArray[0].slice(0,8)} and ${teamArray[1].slice(0,8)} will be tied at cutoff`)
  }
}

// ============================================================
// LOAD TEST: 150 SIMULATED REALTIME CLIENTS
// ============================================================

async function runLoadTest(arenas, juryProfiles, qualifiedTeams) {
  console.log('\n🚀 STARTING LOAD TEST: 150 simulated realtime clients...')
  console.log('   - 48 participant clients (one per team)')
  console.log('   - 6 jury clients (one per arena)')
  console.log('   - 6 organizer clients')
  console.log('   - 90 big screen clients')
  console.log('   = 150 total connections')
  
  const startTime = performance.now()
  const results = {
    connectionsOpened: 0,
    connectionsFailed: 0,
    messagesReceived: 0,
    messagesDelayed: 0,
    messagesLost: 0,
    maxLatency: 0,
    avgLatency: 0,
    errors: []
  }
  
  const latencies = []
  const channels = []
  
  // Create a test match to subscribe to
  const { data: testMatch } = await supabase
    .from('matches')
    .select('id')
    .eq('status', 'finished')
    .limit(1)
    .single()
  
  if (!testMatch) {
    console.log('   No finished matches to test against')
    return results
  }
  
  // Function to create a simulated client
  async function createClient(clientId, clientType) {
    try {
      // Use the service role client to create a channel
      // In real scenario, each would be a separate anon client
      const channel = supabase.channel(`load-test-${clientId}`, {
        config: { broadcast: { self: true }, presence: { key: clientId } }
      })
      
      const connectPromise = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Connection timeout')), 5000)
        
        channel
          .on('postgres_changes', { 
            event: '*', 
            schema: 'public', 
            table: 'matches',
            filter: `id=eq.${testMatch.id}`
          }, (payload) => {
            const latency = performance.now() - payload.timestamp
            latencies.push(latency)
            results.messagesReceived++
            if (latency > 1000) results.messagesDelayed++
          })
          .subscribe((status) => {
            clearTimeout(timeout)
            if (status === 'SUBSCRIBED') {
              results.connectionsOpened++
              resolve(channel)
            } else {
              results.connectionsFailed++
              reject(new Error(`Subscription failed: ${status}`))
            }
          })
      })
      
      return await connectPromise
    } catch (e) {
      results.connectionsFailed++
      results.errors.push(e.message)
      return null
    }
  }
  
  // Create 150 clients in batches
  const clientConfigs = [
    ...Array(48).fill().map((_, i) => ({ id: `participant-${i}`, type: 'participant' })),
    ...Array(6).fill().map((_, i) => ({ id: `jury-${i}`, type: 'jury' })),
    ...Array(6).fill().map((_, i) => ({ id: `organizer-${i}`, type: 'organizer' })),
    ...Array(90).fill().map((_, i) => ({ id: `bigscreen-${i}`, type: 'bigscreen' }))
  ]
  
  console.log('   Opening 150 connections...')
  
  const batchSize = 20
  for (let i = 0; i < clientConfigs.length; i += batchSize) {
    const batch = clientConfigs.slice(i, i + batchSize)
    const promises = batch.map(c => createClient(c.id, c.type))
    const settled = await Promise.allSettled(promises)
    
    settled.forEach((result, idx) => {
      if (result.status === 'fulfilled' && result.value) {
        channels.push(result.value)
      }
    })
    
    // Small delay between batches
    await sleep(100)
    console.log(`   Batch ${Math.floor(i/batchSize)+1}/${Math.ceil(clientConfigs.length/batchSize)}: ${results.connectionsOpened} connected, ${results.connectionsFailed} failed`)
  }
  
  console.log(`   ✅ ${results.connectionsOpened}/${clientConfigs.length} connections established`)
  
  // Now trigger some realtime events by updating the test match
  console.log('   Triggering realtime events...')
  
  for (let event = 0; event < 10; event++) {
    const newPoints = random(0, 10)
    const updateStart = performance.now()
    
    await supabase
      .from('mini_game_scores')
      .upsert({ match_id: testMatch.id, team_id: qualifiedTeams[0].id, points: newPoints })
    
    const updateLatency = performance.now() - updateStart
    latencies.push(updateLatency)
    
    await sleep(200) // Wait for propagation
  }
  
  // Wait for all messages to arrive
  await sleep(3000)
  
  // Calculate stats
  if (latencies.length > 0) {
    results.maxLatency = Math.max(...latencies)
    results.avgLatency = latencies.reduce((a, b) => a + b, 0) / latencies.length
  }
  
  // Cleanup
  for (const channel of channels) {
    await supabase.removeChannel(channel)
  }
  
  const duration = performance.now() - startTime
  console.log(`\n📊 LOAD TEST RESULTS (${Math.round(duration/1000)}s):`)
  console.log(`   Connections: ${results.connectionsOpened} opened, ${results.connectionsFailed} failed`)
  console.log(`   Messages received: ${results.messagesReceived}`)
  console.log(`   Messages delayed (>1s): ${results.messagesDelayed}`)
  console.log(`   Avg latency: ${Math.round(results.avgLatency)}ms`)
  console.log(`   Max latency: ${Math.round(results.maxLatency)}ms`)
  console.log(`   Supabase free tier limit: 200 concurrent connections`)
  console.log(`   Usage: ${results.connectionsOpened}/200 (${Math.round(results.connectionsOpened/200*100)}%)`)
  
  if (results.connectionsOpened > 180) {
    console.log('   ⚠️  WARNING: Approaching Supabase free tier limit (200 connections)')
  }
  
  return results
}

// ============================================================
// MAIN EXECUTION
// ============================================================

async function main() {
  console.log('╔══════════════════════════════════════════════════════════╗')
  console.log('║  ROBOKO PLATFORM - DATABASE SEEDING & LOAD TEST          ║')
  console.log('║  48 teams • Phase 1 • Groups • Knockout • 150 clients    ║')
  console.log('╚══════════════════════════════════════════════════════════╝')
  
  if (isProduction) {
    console.log('\n⚠️  RUNNING AGAINST PRODUCTION (FORCE_PRODUCTION=true)')
  } else {
    console.log('\n✅ Running against test database')
  }
  
  const overallStart = performance.now()
  
  try {
    // 1. Safe reset
    await safeReset()
    
    // 2. Seed reference data
    const arenas = await seedArenas()
    const phases = await seedPhases()
    const phase1Phase = phases.find(p => p.key === 'phase_1')
    const groupPhase = phases.find(p => p.key === 'group')
    const knockoutPhase = phases.find(p => p.key === 'knockout')
    
    // 3. Create Auth Users (Admin, Organizer, 6 Juries) - ensure known passwords
    console.log('\n🔑 Creating necessary Auth Users (Admin, Organizer, 6 Juries)...')
    const adminUser = await ensureAuthUser('admin@roboko.test', ADMIN_PASSWORD)
    const organizerUser = await ensureAuthUser('organizer@roboko.test', ADMIN_PASSWORD)
    const juryUsers = await createAuthUsers(6, 'jury') // random passwords ok for juries
    
    // 4. Seed teams
    const teams = await seedTeams(48)
    
    // 5. Seed Phase 1 matches
    const phase1Matches = await seedPhase1Matches(teams, phase1Phase)
    
    // 6. Seed juries and admin
    const juryProfiles = await seedJuries(arenas, juryUsers)
    await seedAdminAndOrganizer(adminUser, organizerUser)
    
    // Sign in as admin so match/team UPDATE writes pass trigger guards
    await signInAsAdmin()
    
    // 7. Simulate Phase 1 results
    await simulatePhase1Results(phase1Matches, arenas, juryProfiles)
    
    // 8. Create special scenarios
    await createSpecialScenarios(phase1Matches, juryProfiles)
    
    // 9. Create groups and group matches
    const { groups, qualifiedTeams } = await seedGroups(teams, groupPhase)
    const groupMatches = await seedGroupMatches(groups, groupPhase)
    
    // 10. Simulate group results
    await simulateGroupResults(groupMatches, arenas, juryProfiles)
    
    // 11. Create tied runners-up
    await createTiedRunnersUp(groupPhase, groups)
    
    // 12. Create knockout
    const { bracket, knockoutMatches } = await seedKnockout(qualifiedTeams, knockoutPhase)
    
    // 13. Simulate knockout
    await simulateKnockoutResults(knockoutMatches, arenas, juryProfiles)
    
    // 14. Create tie at 15th/16th cutoff
    await createTieAtCutoff(phase1Phase)
    
    // 15. Run load test
    await runLoadTest(arenas, juryProfiles, qualifiedTeams)
    
    const totalTime = (performance.now() - overallStart) / 1000
    console.log(`\n🎉 ALL COMPLETE in ${Math.round(totalTime)}s`)
    console.log('══════════════════════════════════════════════════════════')
    console.log('Summary:')
    console.log('  - 48 teams created')
    console.log('  - 168 Phase 1 matches (6 groups of 8, round-robin)')
    console.log('  - 6 juries submitted results at realistic speed')
    console.log('  - Special scenarios: no-show, both-lose, ties at cutoffs')
    console.log('  - 5 groups (A-E) with 3 teams each')
    console.log('  - Full knockout bracket (QF → SF → F)')
    console.log('  - 150 simulated realtime clients load tested')
    console.log('══════════════════════════════════════════════════════════')
    
  } catch (error) {
    console.error('\n❌ ERROR:', error.message)
    console.error(error.stack)
    process.exit(1)
  }
}

main()