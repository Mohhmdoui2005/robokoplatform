#!/usr/bin/env node
/**
 * Cleanup Script — Remove ALL competition data (teams, matches, profiles, etc.)
 * Keeps reference data (arenas, phases) intact.
 * Run with: node scripts/cleanup-data.mjs
 */

import { createClient } from '@supabase/supabase-js'

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

// Use service role to bypass RLS for cleanup
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: {
    fetch: (url, options = {}) => {
      const headers = new Headers(options.headers)
      headers.set('Authorization', `Bearer ${SUPABASE_SERVICE_KEY}`)
      headers.set('apikey', SUPABASE_SERVICE_KEY)
      return fetch(url, { ...options, headers })
    }
  }
})

async function cleanup() {
  console.log('🧹 Starting cleanup of competition data...\n')

  // Delete in FK order (children first)
  const tables = [
    { name: 'warnings', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'mini_game_scores', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'match_rounds', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'matches', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'group_members', filter: '?team_id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'groups', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'knockout_slots', filter: '?team_id=not.is.null' },
    { name: 'knockout_brackets', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'profiles', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
    { name: 'teams', filter: '?id=neq.00000000-0000-0000-0000-000000000000' },
  ]

  for (const { name, filter } of tables) {
    try {
      const { error } = await supabase.from(name).delete().neq('id', '00000000-0000-0000-0000-000000000000')
      if (error) {
        // Try alternative filter for tables without 'id'
        if (name === 'group_members') {
          const { error: e2 } = await supabase.from(name).delete().neq('team_id', '00000000-0000-0000-0000-000000000000')
          if (e2) throw e2
        } else if (name === 'knockout_slots') {
          const { error: e2 } = await supabase.from(name).delete().not('team_id', 'is', null)
          if (e2) throw e2
        } else {
          throw error
        }
      }
      console.log(`  ✅ Cleared ${name}`)
    } catch (e) {
      if (!e.message?.includes('does not exist')) {
        console.warn(`  ⚠️  ${name}: ${e.message}`)
      }
    }
  }

  // Clean up test auth users (seeded ones)
  try {
    const { data: users } = await supabase.auth.admin.listUsers()
    const testUsers = users.users.filter(u => u.email?.endsWith('@roboko.test'))
    for (const user of testUsers) {
      await supabase.auth.admin.deleteUser(user.id)
      console.log(`  ✅ Deleted auth user: ${user.email}`)
    }
  } catch (e) {
    console.warn(`  ⚠️  Auth cleanup: ${e.message}`)
  }

  console.log('\n🎉 Cleanup complete. Reference data (arenas, phases) preserved.')
}

cleanup().catch(e => {
  console.error('❌ Cleanup failed:', e.message)
  process.exit(1)
})