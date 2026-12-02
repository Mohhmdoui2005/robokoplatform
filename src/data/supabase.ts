import { createClient } from '@supabase/supabase-js'
import { env } from '../lib/env'

/** The single Supabase client used by the data-access layer. */
export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey)
