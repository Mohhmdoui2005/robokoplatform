import { supabase } from './supabase'

/** A dohyo (arena). Exactly six exist, seeded by the reference migration. */
export type Arena = {
  id: string
  number: number
  name: string
}

/** All dohyos, for admin match scheduling. */
export async function fetchArenas(): Promise<Arena[]> {
  const { data, error } = await supabase
    .from('arenas')
    .select('id, number, name')
    .order('number')

  if (error) throw error

  return (data ?? []).map((row) => ({
    id: row.id as string,
    number: row.number as number,
    name: row.name as string,
  }))
}

/** The arena a jury member is assigned to. */
export async function fetchArena(arenaId: string): Promise<Arena | null> {
  const { data, error } = await supabase
    .from('arenas')
    .select('id, number, name')
    .eq('id', arenaId)
    .maybeSingle()

  if (error) throw error
  if (!data) return null

  return { id: data.id, number: data.number, name: data.name }
}
