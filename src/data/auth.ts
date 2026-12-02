import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { isRole, type Role } from '../lib/roles'
import { supabase } from './supabase'

/**
 * Badge accounts (participants, jury, organizers) sign in with a short code
 * and a 6-digit PIN. Supabase Auth needs an email, so the code is mapped to a
 * synthetic address on a reserved domain. Nothing is ever sent to it, and the
 * mapping means no lookup request can reveal which codes exist.
 */
export const BADGE_EMAIL_DOMAIN = 'badge.roboko.invalid'

export type Profile = {
  id: string
  role: Role
  displayName: string
  teamId: string | null
  arenaId: string | null
}

/** Lowercase, trimmed, spaces become hyphens. */
export function normalizeBadgeCode(input: string): string {
  return input.trim().toLowerCase().replace(/\s+/g, '-')
}

/** 3–24 characters: letters, digits, and inner hyphens. */
export function isValidBadgeCode(code: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/.test(code)
}

export function badgeCodeToEmail(code: string): string {
  return `${code}@${BADGE_EMAIL_DOMAIN}`
}

export function signInWithBadge(code: string, pin: string) {
  return supabase.auth.signInWithPassword({
    email: badgeCodeToEmail(normalizeBadgeCode(code)),
    password: pin,
  })
}

export function signInWithEmail(email: string, password: string) {
  return supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  })
}

export function signOut() {
  // Local scope: signing out on one device leaves other sessions alone.
  return supabase.auth.signOut({ scope: 'local' })
}

export function getSession() {
  return supabase.auth.getSession()
}

export function onAuthStateChange(
  handler: (event: AuthChangeEvent, session: Session | null) => void,
) {
  return supabase.auth.onAuthStateChange(handler)
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, role, display_name, team_id, arena_id')
    .eq('id', userId)
    .maybeSingle()

  if (error) throw error
  if (!data || !isRole(data.role)) return null

  return {
    id: data.id,
    role: data.role,
    displayName: data.display_name,
    teamId: data.team_id,
    arenaId: data.arena_id,
  }
}
