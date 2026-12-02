// Admin team and login management.
//
// Runs with the service-role key so it can create and delete Supabase Auth
// users. Every call must carry an admin's JWT; the profile is checked before
// any privileged action. Database mutations go through RPCs using the caller's
// JWT, so the audit triggers record the real admin.
//
// Deploy:
//   npx supabase functions deploy admin-teams
//
// The service-role key is injected by Supabase; never expose it to the browser.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const BADGE_DOMAIN = 'badge.roboko.invalid'
const MAX_IMPORT_ROWS = 200

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type ApiError = { code: string; message: string }

class AdminError extends Error {
  code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function ok(data: unknown): Response {
  return json({ ok: true, data })
}

function fail(error: ApiError, status = 200): Response {
  return json({ ok: false, error }, status)
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AdminError('INVALID_INPUT', `${field} is required.`)
  }
  return value.trim()
}

function normalizeCode(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '-')
}

function isValidCode(code: string): boolean {
  return /^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$/.test(code)
}

function randomPin(): string {
  const values = new Uint32Array(1)
  crypto.getRandomValues(values)
  return String(values[0] % 1_000_000).padStart(6, '0')
}

function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20)

  if (base.length < 3) {
    return `team-${base || 'x'}`.slice(0, 24).replace(/-+$/g, '')
  }
  return base
}

function mapDbError(raw: string): AdminError {
  const message = String(raw ?? '')
  const token = message.split('\n')[0].trim()

  const known: Record<string, string> = {
    ADMIN_ONLY: 'Only an admin can do that.',
    NAME_REQUIRED: 'Enter a team name.',
    INVALID_CODE: 'That login code is not valid.',
    INVALID_PIN: 'A PIN must be exactly 6 digits.',
    TEAM_NOT_FOUND: 'That team no longer exists.',
    ACCOUNT_EXISTS: 'That team already has a login.',
    HAS_MATCHES: 'This team has matches, so it cannot be deleted. Withdraw it instead.',
    IN_GROUP: 'This team is in a group. Remove it from the group first.',
    NO_ACCOUNT: 'This team has no login to change.',
    UNFINISHED_RESULTS:
      'An unfinished match already has results. Finish or correct it first.',
    UNFINISHED_OUTCOME:
      'An unfinished match already has a special outcome. Review it first.',
    INVALID_STATUS: 'Choose withdrawn or disqualified.',
  }

  if (known[token]) return new AdminError(token, known[token])

  if (
    message.includes('teams_name_lower_unique') ||
    message.includes('teams_name_unique')
  ) {
    return new AdminError('NAME_TAKEN', 'Another team already uses that name.')
  }
  if (message.includes('team_credentials_code_unique')) {
    return new AdminError('CODE_TAKEN', 'Another team already uses that code.')
  }
  if (message.includes('team_credentials_pin_format')) {
    return new AdminError('INVALID_PIN', 'A PIN must be exactly 6 digits.')
  }

  console.error('Unmapped database error:', message)
  return new AdminError('DB_ERROR', 'The change could not be saved. Try again.')
}

async function uniqueCode(
  admin: SupabaseClient,
  base: string,
  taken: Set<string>,
): Promise<string> {
  const { data, error } = await admin
    .from('team_credentials')
    .select('login_code')
    .like('login_code', `${base}%`)

  if (error) throw mapDbError(error.message)

  const used = new Set<string>(taken)
  for (const row of data ?? []) used.add(row.login_code)

  if (!used.has(base)) return base

  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base}-${suffix}`.slice(0, 24).replace(/-+$/g, '')
    if (!used.has(candidate)) return candidate
  }

  throw new AdminError('CODE_EXHAUSTED', 'Could not generate a unique code.')
}

function isEmailExists(error: { message?: string } | null): boolean {
  const message = String(error?.message ?? '').toLowerCase()
  return (
    message.includes('already') ||
    message.includes('exists') ||
    message.includes('registered')
  )
}

async function createAuthUser(
  admin: SupabaseClient,
  name: string,
  code: string,
  pin: string,
) {
  return admin.auth.admin.createUser({
    email: `${code}@${BADGE_DOMAIN}`,
    password: pin,
    email_confirm: true,
    user_metadata: { display_name: name },
  })
}

type CreatedTeam = {
  teamId: string
  name: string
  code: string
  pin: string
}

async function createTeamWithAccount(
  admin: SupabaseClient,
  caller: SupabaseClient,
  name: string,
  requestedCode: string | null,
  taken: Set<string>,
): Promise<CreatedTeam> {
  const cleanName = name.trim()
  if (!cleanName) throw new AdminError('INVALID_INPUT', 'Enter a team name.')

  let code = requestedCode
    ? normalizeCode(requestedCode)
    : await uniqueCode(admin, slugify(cleanName), taken)

  if (!isValidCode(code)) {
    throw new AdminError('INVALID_CODE', 'That login code is not valid.')
  }
  if (taken.has(code)) {
    throw new AdminError('CODE_TAKEN', 'Another team already uses that code.')
  }

  const { data: existing } = await admin
    .from('team_credentials')
    .select('team_id')
    .eq('login_code', code)
    .maybeSingle()
  if (existing) {
    throw new AdminError('CODE_TAKEN', 'Another team already uses that code.')
  }

  let pin = randomPin()
  let userId: string | null = null
  let lastAuthError: { message?: string } | null = null

  const attempts = requestedCode ? 1 : 6
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { data, error } = await createAuthUser(admin, cleanName, code, pin)
    if (!error && data.user) {
      userId = data.user.id
      break
    }

    lastAuthError = error
    if (requestedCode || !isEmailExists(error)) break

    // Generated code collided with a manually created address; try the next.
    taken.add(code)
    code = await uniqueCode(admin, slugify(cleanName), taken)
    pin = randomPin()
  }

  if (!userId) {
    if (isEmailExists(lastAuthError)) {
      throw new AdminError('CODE_TAKEN', 'That login code is already in use.')
    }
    throw new AdminError(
      'AUTH_CREATE_FAILED',
      lastAuthError?.message ||
        'The login could not be created. Check the project auth settings.',
    )
  }

  const { data: teamId, error } = await caller.rpc('admin_create_team', {
    p_name: cleanName,
    p_code: code,
    p_pin: pin,
    p_user_id: userId,
  })

  if (error) {
    await admin.auth.admin.deleteUser(userId)
    throw mapDbError(error.message)
  }

  taken.add(code)
  return { teamId: teamId as string, name: cleanName, code, pin }
}

async function createAccountForTeam(
  admin: SupabaseClient,
  caller: SupabaseClient,
  team: { id: string; name: string },
  taken: Set<string>,
): Promise<{ teamId: string; name: string; code: string; pin: string }> {
  let code = await uniqueCode(admin, slugify(team.name), taken)
  let pin = randomPin()
  let userId: string | null = null
  let lastError: { message?: string } | null = null

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { data, error } = await createAuthUser(admin, team.name, code, pin)
    if (!error && data.user) {
      userId = data.user.id
      break
    }

    lastError = error
    if (!isEmailExists(error)) break

    taken.add(code)
    code = await uniqueCode(admin, slugify(team.name), taken)
    pin = randomPin()
  }

  if (!userId) {
    throw new AdminError(
      'AUTH_CREATE_FAILED',
      lastError?.message || 'The login could not be created.',
    )
  }

  const { error: rpcError } = await caller.rpc('admin_create_account', {
    p_team_id: team.id,
    p_code: code,
    p_pin: pin,
    p_user_id: userId,
  })

  if (rpcError) {
    await admin.auth.admin.deleteUser(userId)
    throw mapDbError(rpcError.message)
  }

  taken.add(code)
  return { teamId: team.id, name: team.name, code, pin }
}

async function handle(
  admin: SupabaseClient,
  caller: SupabaseClient,
  action: string,
  body: Record<string, unknown>,
): Promise<Response> {
  switch (action) {
    case 'create_team': {
      const name = requireString(body.name, 'Team name')
      const requested =
        typeof body.code === 'string' && body.code.trim()
          ? body.code.trim()
          : null
      const created = await createTeamWithAccount(
        admin,
        caller,
        name,
        requested,
        new Set(),
      )
      return ok(created)
    }

    case 'update_team': {
      const teamId = requireString(body.teamId, 'Team')
      const name = requireString(body.name, 'Team name')
      const { error } = await caller.rpc('admin_update_team', {
        p_team_id: teamId,
        p_name: name,
      })
      if (error) throw mapDbError(error.message)
      return ok(null)
    }

    case 'delete_team': {
      const teamId = requireString(body.teamId, 'Team')

      const { data: userId, error: removeError } = await caller.rpc(
        'admin_remove_team_login',
        { p_team_id: teamId },
      )
      if (removeError) throw mapDbError(removeError.message)

      if (userId) {
        const { error: authError } = await admin.auth.admin.deleteUser(
          userId as string,
        )
        if (authError) {
          throw new AdminError(
            'AUTH_DELETE_FAILED',
            'The team login could not be deleted. The team was left in place; try removing it again.',
          )
        }
      }

      const { error } = await caller.rpc('admin_delete_team', {
        p_team_id: teamId,
      })
      if (error) throw mapDbError(error.message)
      return ok(null)
    }

    case 'withdraw_team': {
      const teamId = requireString(body.teamId, 'Team')
      const status = requireString(body.status, 'Status')
      const confirm = body.confirm === true

      const { data, error } = await caller.rpc('admin_withdraw_team', {
        p_team_id: teamId,
        p_status: status,
        p_confirm: confirm,
      })
      if (error) throw mapDbError(error.message)
      return ok(data)
    }

    case 'reset_pin': {
      const teamId = requireString(body.teamId, 'Team')

      const { data: credential, error: credentialError } = await admin
        .from('team_credentials')
        .select('user_id, login_code, pin')
        .eq('team_id', teamId)
        .maybeSingle()

      if (credentialError) throw mapDbError(credentialError.message)

      let userId = credential?.user_id as string | undefined
      let code = credential?.login_code as string | undefined
      const oldPin = credential?.pin as string | undefined
      let oldEmail: string | undefined
      let changeEmail = false

      // A login created manually in the dashboard has no credential row yet.
      // If its address is not a badge address, convert it so the team can sign
      // in with a code from then on.
      if (!userId) {
        const { data: profile, error: profileError } = await admin
          .from('profiles')
          .select('id')
          .eq('team_id', teamId)
          .eq('role', 'participant')
          .maybeSingle()

        if (profileError) throw mapDbError(profileError.message)
        if (!profile) {
          throw new AdminError('NO_ACCOUNT', 'This team has no login to reset.')
        }
        userId = profile.id as string

        const { data: authUser, error: authError } =
          await admin.auth.admin.getUserById(userId)
        if (authError || !authUser.user?.email) {
          throw new AdminError(
            'NO_ACCOUNT',
            'The login for this team could not be found.',
          )
        }

        oldEmail = authUser.user.email
        const existingCode = oldEmail.split('@')[0]
        const badgeEmail = oldEmail
          .toLowerCase()
          .endsWith(`@${BADGE_DOMAIN}`)

        if (badgeEmail && isValidCode(existingCode)) {
          code = existingCode
        } else {
          const { data: team } = await admin
            .from('teams')
            .select('name')
            .eq('id', teamId)
            .maybeSingle()
          code = await uniqueCode(
            admin,
            slugify(team?.name ?? 'team'),
            new Set(),
          )
          changeEmail = true
        }
      }

      if (!code || !isValidCode(code)) {
        throw new AdminError(
          'INVALID_CODE',
          'The existing login code cannot be represented on a badge.',
        )
      }

      const pin = randomPin()
      const { error: authError } = await admin.auth.admin.updateUserById(
        userId,
        changeEmail
          ? {
              email: `${code}@${BADGE_DOMAIN}`,
              email_confirm: true,
              password: pin,
            }
          : { password: pin },
      )
      if (authError) {
        throw new AdminError(
          'AUTH_UPDATE_FAILED',
          authError.message || 'The PIN could not be changed.',
        )
      }

      const { error: rpcError } = credential
        ? await caller.rpc('admin_set_pin', { p_team_id: teamId, p_pin: pin })
        : await caller.rpc('admin_upsert_credentials', {
            p_team_id: teamId,
            p_code: code,
            p_pin: pin,
          })

      if (rpcError) {
        const restore: { password?: string; email?: string } = {}
        if (oldPin) restore.password = oldPin
        if (oldEmail && changeEmail) restore.email = oldEmail
        if (restore.password || restore.email) {
          await admin.auth.admin.updateUserById(userId, restore)
        }
        throw mapDbError(rpcError.message)
      }

      return ok({ teamId, code, pin })
    }

    case 'create_staff': {
      const email = requireString(body.email, 'Email')
      const name = requireString(body.name, 'Name')
      const role = requireString(body.role, 'Role') // 'jury' or 'organizer'
      const arenaId = body.arenaId ? requireString(body.arenaId, 'Arena') : null

      if (role !== 'jury' && role !== 'organizer') {
        throw new AdminError('INVALID_ROLE', 'Role must be jury or organizer.')
      }
      if (role === 'jury' && !arenaId) {
        throw new AdminError('MISSING_ARENA', 'Jury must be assigned to an arena.')
      }

      // Generate a secure random password
      const password = crypto.randomUUID().slice(0, 12) + 'A1!'

      const { data: authData, error: authError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { display_name: name },
      })
      if (authError) {
        if (isEmailExists(authError)) {
          throw new AdminError('EMAIL_EXISTS', 'A user with this email already exists.')
        }
        throw new AdminError('AUTH_CREATE_FAILED', authError.message)
      }
      const userId = authData.user.id

      // Create profile
      const { error: profileError } = await caller.rpc('admin_create_staff_profile', {
        p_user_id: userId,
        p_role: role,
        p_display_name: name,
        p_arena_id: arenaId,
      })
      if (profileError) {
        await admin.auth.admin.deleteUser(userId)
        throw mapDbError(profileError.message)
      }

      return ok({ userId, email, password, role, arenaId })
    }
    case 'bulk_create_accounts': {
      const requestedIds = Array.isArray(body.teamIds)
        ? new Set(body.teamIds.filter((id): id is string => typeof id === 'string'))
        : null

      const [teamsResult, profilesResult] = await Promise.all([
        admin.from('teams').select('id, name').order('name'),
        admin.from('profiles').select('team_id').eq('role', 'participant'),
      ])

      if (teamsResult.error) throw mapDbError(teamsResult.error.message)
      if (profilesResult.error) throw mapDbError(profilesResult.error.message)

      const withAccount = new Set(
        (profilesResult.data ?? [])
          .map((row) => row.team_id)
          .filter((id): id is string => Boolean(id)),
      )

      const missing = (teamsResult.data ?? []).filter(
        (team) =>
          !withAccount.has(team.id) && (!requestedIds || requestedIds.has(team.id)),
      )

      const results: Array<Record<string, unknown>> = []
      const taken = new Set<string>()

      for (const team of missing) {
        try {
          const created = await createAccountForTeam(
            admin,
            caller,
            team,
            taken,
          )
          results.push({ ok: true, ...created })
        } catch (error) {
          const mapped =
            error instanceof AdminError
              ? error
              : new AdminError('UNEXPECTED', 'The account could not be created.')
          results.push({
            ok: false,
            teamId: team.id,
            name: team.name,
            code: null,
            pin: null,
            error: { code: mapped.code, message: mapped.message },
          })
        }
      }

      return ok({ results })
    }

    case 'import_teams': {
      const rows = Array.isArray(body.rows) ? body.rows : null
      if (!rows) {
        throw new AdminError('INVALID_INPUT', 'The CSV has no rows.')
      }
      if (rows.length > MAX_IMPORT_ROWS) {
        throw new AdminError(
          'TOO_MANY_ROWS',
          `Import at most ${MAX_IMPORT_ROWS} teams at a time.`,
        )
      }

      const [teamsResult, credentialsResult] = await Promise.all([
        admin.from('teams').select('name'),
        admin.from('team_credentials').select('login_code'),
      ])
      if (teamsResult.error) throw mapDbError(teamsResult.error.message)
      if (credentialsResult.error) {
        throw mapDbError(credentialsResult.error.message)
      }

      const names = new Set(
        (teamsResult.data ?? []).map((row) => row.name.trim().toLowerCase()),
      )
      const taken = new Set(
        (credentialsResult.data ?? []).map((row) => row.login_code as string),
      )

      const results: Array<Record<string, unknown>> = []

      for (let index = 0; index < rows.length; index += 1) {
        const raw = rows[index] as Record<string, unknown>
        const name =
          typeof raw?.name === 'string' ? raw.name.trim() : ''
        const code =
          typeof raw?.code === 'string' && raw.code.trim()
            ? raw.code.trim()
            : null

        if (!name) {
          results.push({
            ok: false,
            index,
            name: '',
            error: { code: 'NAME_REQUIRED', message: 'Enter a team name.' },
          })
          continue
        }

        if (names.has(name.toLowerCase())) {
          results.push({
            ok: false,
            index,
            name,
            error: {
              code: 'NAME_TAKEN',
              message: 'Another team already uses that name.',
            },
          })
          continue
        }

        if (code && (!isValidCode(normalizeCode(code)) || taken.has(normalizeCode(code)))) {
          results.push({
            ok: false,
            index,
            name,
            error: {
              code: 'CODE_TAKEN',
              message: 'That login code is invalid or already used.',
            },
          })
          continue
        }

        try {
          const created = await createTeamWithAccount(
            admin,
            caller,
            name,
            code,
            taken,
          )
          names.add(name.toLowerCase())
          results.push({ ok: true, index, ...created })
        } catch (error) {
          const mapped =
            error instanceof AdminError
              ? error
              : new AdminError('UNEXPECTED', 'The team could not be created.')
          results.push({
            ok: false,
            index,
            name,
            error: { code: mapped.code, message: mapped.message },
          })
        }
      }

      return ok({ results })
    }

    default:
      return fail({ code: 'UNKNOWN_ACTION', message: 'Unknown action.' }, 400)
  }
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return fail({ code: 'METHOD_NOT_ALLOWED', message: 'POST only.' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!supabaseUrl || !anonKey || !serviceKey) {
    return fail(
      {
        code: 'NOT_CONFIGURED',
        message: 'The admin service is not configured on Supabase.',
      },
      500,
    )
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization) {
    return fail(
      { code: 'UNAUTHORIZED', message: 'Sign in as an admin first.' },
      401,
    )
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const caller = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  })

  try {
    const token = authorization.replace(/^Bearer\s+/i, '')
    const { data: userData, error: userError } =
      await admin.auth.getUser(token)
    if (userError || !userData.user) {
      return fail(
        {
          code: 'UNAUTHORIZED',
          message: 'Your session ended. Sign in again.',
        },
        401,
      )
    }

    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('role')
      .eq('id', userData.user.id)
      .maybeSingle()

    if (profileError) {
      return fail(
        { code: 'DB_ERROR', message: 'Your profile could not be checked.' },
        500,
      )
    }
    if (!profile || profile.role !== 'admin') {
      return fail(
        { code: 'FORBIDDEN', message: 'Only admins can manage teams.' },
        403,
      )
    }

    let body: Record<string, unknown>
    try {
      body = (await request.json()) as Record<string, unknown>
    } catch {
      return fail({ code: 'INVALID_JSON', message: 'Invalid request body.' }, 400)
    }

    const action = typeof body.action === 'string' ? body.action : ''
    if (!action) {
      return fail({ code: 'INVALID_INPUT', message: 'Missing action.' }, 400)
    }

    return await handle(admin, caller, action, body)
  } catch (error) {
    if (error instanceof AdminError) {
      return fail({ code: error.code, message: error.message })
    }
    console.error('Unhandled admin-teams error:', error)
    return fail(
      {
        code: 'UNEXPECTED',
        message: 'Something went wrong. Try again.',
      },
      500,
    )
  }
})
