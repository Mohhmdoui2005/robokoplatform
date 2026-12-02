/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useEffect, useState } from 'react'
import { CredentialSheet, type CredentialRow } from '../../components/admin/CredentialSheet'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import {
  bulkCreateAccounts,
  createStaffAccount,
  fetchStaffAccounts,
  resetPin,
  type BulkAccountResult,
  type StaffAccount,
  type StaffRow,
} from '../../data/accounts'
import { fetchArenas, type Arena } from '../../data/dohyos'
import { AdminApiError } from '../../data/adminApi'
import {
  auditEntrySummary,
  fetchRecentAudit,
  type AuditEntry,
} from '../../data/auditLog'
import { fetchAdminTeams, type AdminTeam } from '../../data/teams'

function describeError(error: unknown): string {
  if (error instanceof AdminApiError) return error.message
  if (error instanceof Error) return error.message
  return 'Something went wrong. Try again.'
}

function credentialRows(teams: AdminTeam[]): CredentialRow[] {
  return teams
    .filter((team) => team.loginCode && team.pin)
    .map((team) => ({
      name: team.name,
      code: team.loginCode as string,
      pin: team.pin as string,
    }))
}

function formatTime(value: string): string {
  return new Date(value).toLocaleString()
}

export function AccountsPage() {
  const [teams, setTeams] = useState<AdminTeam[]>([])
  const [staff, setStaff] = useState<StaffRow[]>([])
  const [arenas, setArenas] = useState<Arena[]>([])
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showPins, setShowPins] = useState(false)

  const [resetTarget, setResetTarget] = useState<AdminTeam | null>(null)
  const [bulkOpen, setBulkOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const [credentials, setCredentials] = useState<{
    title: string
    rows: CredentialRow[]
  } | null>(null)

  // Staff creation dialog state
  const [staffCreateOpen, setStaffCreateOpen] = useState(false)
  const [staffForm, setStaffForm] = useState<{
    email: string
    name: string
    role: 'jury' | 'organizer'
    arenaId: string | null
  }>({ email: '', name: '', role: 'jury', arenaId: null })
  const [createdStaff, setCreatedStaff] = useState<StaffAccount | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextTeams, nextStaff, nextArenas, nextAudit] = await Promise.all([
        fetchAdminTeams(),
        fetchStaffAccounts(),
        fetchArenas(),
        fetchRecentAudit(30),
      ])
      setTeams(nextTeams)
      setStaff(nextStaff)
      setArenas(nextArenas)
      setAudit(nextAudit)
    } catch (caught) {
      setError(describeError(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const missing = teams.filter((team) => !team.hasAccount)
  const stored = credentialRows(teams)

  function showErrorInDialog(caught: unknown) {
    setDialogError(describeError(caught))
    setBusy(false)
  }

  async function runBulk() {
    setBusy(true)
    setDialogError(null)
    try {
      const { results } = await bulkCreateAccounts()
      const successes = results.filter(
        (row): row is Extract<BulkAccountResult, { ok: true }> => row.ok,
      )
      const failures = results.filter(
        (row): row is Extract<BulkAccountResult, { ok: false }> => !row.ok,
      )

      setBulkOpen(false)
      setBusy(false)

      if (successes.length > 0) {
        setCredentials({
          title: 'New team logins',
          rows: successes.map((row) => ({
            name: row.name,
            code: row.code,
            pin: row.pin,
          })),
        })
      }

      setNotice(
        `${successes.length} login${successes.length === 1 ? '' : 's'} created` +
          (failures.length > 0
            ? `; ${failures.length} failed: ${failures[0].error.message}`
            : '.'),
      )
      void load()
    } catch (caught) {
      showErrorInDialog(caught)
    }
  }

  async function createOne(team: AdminTeam) {
    setCreatingId(team.id)
    setNotice(null)
    try {
      const { results } = await bulkCreateAccounts([team.id])
      const success = results.find(
        (row): row is Extract<BulkAccountResult, { ok: true }> => row.ok,
      )
      if (success) {
        setCredentials({
          title: `New login for ${team.name}`,
          rows: [{ name: success.name, code: success.code, pin: success.pin }],
        })
        setNotice(`Login created for ${team.name}.`)
        void load()
      } else {
        const failure = results[0]
        setNotice(
          failure && !failure.ok
            ? failure.error.message
            : 'The login could not be created.',
        )
      }
    } catch (caught) {
      setNotice(describeError(caught))
    } finally {
      setCreatingId(null)
    }
  }

  async function runReset() {
    if (!resetTarget) return
    setBusy(true)
    setDialogError(null)
    try {
      const result = await resetPin(resetTarget.id)
      const team = resetTarget
      setResetTarget(null)
      setBusy(false)
      setCredentials({
        title: `New PIN for ${team.name}`,
        rows: [{ name: team.name, code: result.code, pin: result.pin }],
      })
      setNotice(`PIN reset for ${team.name}. The old PIN no longer works.`)
      void load()
    } catch (caught) {
      showErrorInDialog(caught)
    }
  }

  function openStaffCreate() {
    setStaffForm({ email: '', name: '', role: 'jury', arenaId: null })
    setCreatedStaff(null)
    setDialogError(null)
    setStaffCreateOpen(true)
  }

  async function runStaffCreate() {
    setBusy(true)
    setDialogError(null)
    try {
      const result = await createStaffAccount(
        staffForm.email,
        staffForm.name,
        staffForm.role,
        staffForm.arenaId,
      )
      setCreatedStaff(result)
      setBusy(false)
      setNotice(
        `${staffForm.role === 'jury' ? 'Jury' : 'Organizer'} created: ${staffForm.name} (${result.email})`,
      )
      void load()
    } catch (caught) {
      showErrorInDialog(caught)
    }
  }

  return (
    <>
      <PageHeader
        title="Accounts"
        description="Team logins, PIN resets, bulk account creation, and the audit trail. Only admins can read codes and PINs."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button
          onClick={() => {
            setDialogError(null)
            setBulkOpen(true)
          }}
          disabled={missing.length === 0}
        >
          Create missing logins ({missing.length})
        </Button>
        <Button
          variant="secondary"
          onClick={() => setCredentials({ title: 'All team logins', rows: stored })}
          disabled={stored.length === 0}
        >
          Print / export codes & PINs
        </Button>
        <Button
          variant="ghost"
          onClick={() => setShowPins((value) => !value)}
          disabled={stored.length === 0}
        >
          {showPins ? 'Hide PINs' : 'Show PINs'}
        </Button>
        <Button
          variant="secondary"
          onClick={openStaffCreate}
        >
          Create staff account
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Badge tone="neutral">{teams.length} teams</Badge>
          <Badge tone="gold">{teams.length - missing.length} logins</Badge>
          {missing.length > 0 && <Badge tone="red">{missing.length} missing</Badge>}
          <Badge tone="neutral">{staff.length} staff</Badge>
        </div>
      </div>

      {notice && (
        <p role="status" className="mt-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800">
          {notice}
        </p>
      )}

      {loading && <LoadingState label="Loading accounts…" className="py-12" />}

      {!loading && error && (
        <ErrorState
          title="Accounts not loaded"
          message={error}
          onRetry={() => void load()}
          className="mt-4"
        />
      )}

      {!loading && !error && teams.length === 0 && (
        <Card className="mt-4">
          <p className="text-sm leading-relaxed text-ink-600">
            No teams yet. Add teams first, then create their logins here.
          </p>
        </Card>
      )}

      {!loading && !error && teams.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-cream-300 bg-cream-50">
          <table className="min-w-full text-left text-sm">
          <caption className="sr-only">Team login accounts</caption>
            <thead className="bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
              <tr>
                <th scope="col" className="px-3 py-3 font-bold">Team</th>
                <th scope="col" className="px-3 py-3 font-bold">Code</th>
                <th scope="col" className="px-3 py-3 font-bold">PIN</th>
                <th scope="col" className="px-3 py-3 text-right font-bold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {teams.map((team) => (
                <tr key={team.id}>
                  <td className="px-3 py-3 font-semibold text-ink-900">
                    {team.name}
                  </td>
                  <td className="px-3 py-3 font-mono text-xs uppercase text-ink-700">
                    {team.loginCode ?? (team.hasAccount ? 'Manual login' : '—')}
                  </td>
                  <td className="px-3 py-3 font-mono text-xs text-ink-700">
                    {team.pin ? (showPins ? team.pin : '••••••') : team.hasAccount ? 'Not stored' : '—'}
                  </td>
                  <td className="px-3 py-3 text-right">
                    {team.hasAccount ? (
                      <Button variant="secondary" size="sm" onClick={() => {
                        setDialogError(null)
                        setResetTarget(team)
                      }}>
                        Reset PIN…
                      </Button>
                    ) : (
                      <Button size="sm" onClick={() => void createOne(team)} disabled={creatingId === team.id}>
                        {creatingId === team.id ? 'Creating…' : 'Create login'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Staff Accounts (Jury / Organizer) */}
      {!loading && !error && (
        <div className="mt-6">
          <h3 className="mb-3 text-lg font-semibold text-ink-900">Staff accounts</h3>
          {staff.length === 0 ? (
            <Card>
              <p className="text-sm leading-relaxed text-ink-600">
                No jury or organizer accounts yet. Click “Create staff account” to
                add one.
              </p>
            </Card>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-cream-300 bg-cream-50">
              <table className="min-w-full text-left text-sm">
          <caption className="sr-only">Staff accounts</caption>
                <thead className="bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
                  <tr>
                    <th scope="col" className="px-3 py-3 font-bold">Name</th>
                    <th scope="col" className="px-3 py-3 font-bold">Email</th>
                    <th scope="col" className="px-3 py-3 font-bold">Role</th>
                    <th scope="col" className="px-3 py-3 font-bold">Arena</th>
                    <th scope="col" className="px-3 py-3 font-bold">User ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {staff.map((s) => (
                    <tr key={s.id}>
                      <td className="px-3 py-3 font-semibold text-ink-900">
                        {s.displayName}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-ink-700">
                        {s.id}@badge.roboko.invalid
                      </td>
                      <td className="px-3 py-3">
                        <Badge
                          tone={s.role === 'jury' ? 'gold' : 'neutral'}
                        >
                          {s.role === 'jury' ? 'Jury' : 'Organizer'}
                        </Badge>
                      </td>
                      <td className="px-3 py-3 text-ink-700">
                        {s.arenaId
                          ? arenas.find((a) => a.id === s.arenaId)?.name ??
                            'Unknown arena'
                          : '—'}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-ink-500">
                        {s.id.slice(0, 8)}…
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <p className="mt-3 text-xs leading-relaxed text-ink-500">
        PINs are stored so they can be reprinted and exported. Anyone with an
        admin login can read them, so keep admin access restricted. A reset
        replaces the old PIN immediately.
      </p>

      <Card title="Recent changes" className="mt-6">
        {audit.length === 0 ? (
          <p className="text-sm text-ink-600">No audit entries yet.</p>
        ) : (
          <ul className="divide-y divide-cream-200 text-sm">
            {audit.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-baseline justify-between gap-2 py-2 first:pt-0 last:pb-0"
              >
                <span className="text-ink-700">
                  <span className="font-semibold text-ink-900">
                    {auditEntrySummary(entry.action, entry.entityType)}
                  </span>
                </span>
                <span className="text-xs text-ink-500">
                  {entry.actorLabel} · {formatTime(entry.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {resetTarget && (
        <Modal
          title={`Reset PIN for ${resetTarget.name}?`}
          description="The old PIN stops working immediately. The new PIN is shown once you confirm and can be printed."
          onClose={busy ? () => undefined : () => setResetTarget(null)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => setResetTarget(null)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button onClick={() => void runReset()} disabled={busy}>
                {busy ? 'Resetting…' : 'Reset PIN'}
              </Button>
            </>
          }
        >
          {dialogError && (
            <p role="alert" className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
              {dialogError}
            </p>
          )}
        </Modal>
      )}

      {bulkOpen && (
        <Modal
          title="Create missing logins?"
          description={`${missing.length} team${
            missing.length === 1 ? '' : 's'
          } have no login. A unique code and 6-digit PIN will be generated for each.`}
          onClose={busy ? () => undefined : () => setBulkOpen(false)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => setBulkOpen(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button onClick={() => void runBulk()} disabled={busy}>
                {busy
                  ? 'Creating…'
                  : `Create ${missing.length} login${
                      missing.length === 1 ? '' : 's'
                    }`}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink-600">
            Existing logins are left untouched. Every new login is recorded in
            the audit log.
          </p>
          {dialogError && (
            <p role="alert" className="mt-3 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
              {dialogError}
            </p>
          )}
        </Modal>
      )}

      {credentials && (
        <Modal
          title="Login details"
          size="lg"
          onClose={() => setCredentials(null)}
          footer={<Button onClick={() => setCredentials(null)}>Done</Button>}
        >
          <CredentialSheet
            title={credentials.title}
            rows={credentials.rows}
            note="Print or download this sheet now. Codes and PINs can also be exported again from this page."
          />
        </Modal>
      )}

      {staffCreateOpen && (
        <Modal
          title="Create staff account"
          description={createdStaff
            ? 'Account created! Copy the credentials below.'
            : 'Enter the staff member details to create an account.'}
          onClose={busy ? () => undefined : () => { setStaffCreateOpen(false); setCreatedStaff(null); }}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => { setStaffCreateOpen(false); setCreatedStaff(null); }}
                disabled={busy}
              >
                {createdStaff ? 'Done' : 'Cancel'}
              </Button>
              {!createdStaff && (
                <Button onClick={() => void runStaffCreate()} disabled={busy}>
                  {busy ? 'Creating…' : 'Create account'}
                </Button>
              )}
            </>
          }
        >
          {createdStaff ? (
            <div className="space-y-3">
              <p className="text-sm font-medium text-emerald-700">
                Account created! Share these credentials securely.
              </p>
              <div className="rounded-lg border border-cream-300 bg-cream-50 p-3 space-y-1 text-sm">
                <div><span className="font-semibold">Email:</span> {createdStaff.email}</div>
                <div><span className="font-semibold">Password:</span> <code className="font-mono">{createdStaff.password}</code></div>
                <div><span className="font-semibold">Role:</span> {createdStaff.role === 'jury' ? 'Jury' : 'Organizer'}</div>
                {createdStaff.arenaId && (
                  <div>
                    <span className="font-semibold">Arena:</span>{' '}
                    {arenas.find((a) => a.id === createdStaff.arenaId)?.name}
                  </div>
                )}
              </div>
              <p className="text-xs text-amber-700">
                This password is shown only once. If lost, reset it via the admin
                dashboard.
              </p>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void runStaffCreate()
              }}
              className="space-y-4"
            >
              <div className="space-y-1">
                <label htmlFor="staff-email" className="block text-sm font-medium text-ink-700">
                  Email
                </label>
                <input
                  id="staff-email"
                  type="email"
                  value={staffForm.email}
                  onChange={(e) =>
                    setStaffForm((prev) => ({ ...prev, email: e.target.value }))
                  }
                  required
                  placeholder="jury@arena.example.com"
                  disabled={busy}
                  className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="staff-name" className="block text-sm font-medium text-ink-700">
                  Display name
                </label>
                <input
                  id="staff-name"
                  value={staffForm.name}
                  onChange={(e) =>
                    setStaffForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  required
                  placeholder="Maya Okonkwo"
                  disabled={busy}
                  className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="staff-role" className="block text-sm font-medium text-ink-700">
                  Role
                </label>
                <select
                  id="staff-role"
                  value={staffForm.role}
                  onChange={(e) =>
                    setStaffForm((prev) => ({ ...prev, role: e.target.value as 'jury' | 'organizer' }))
                  }
                  disabled={busy}
                  className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50"
                >
                  <option value="jury">Jury</option>
                  <option value="organizer">Organizer</option>
                </select>
              </div>
              {staffForm.role === 'jury' && (
                <div className="space-y-1">
                  <label htmlFor="staff-arena" className="block text-sm font-medium text-ink-700">
                    Arena (required for jury)
                  </label>
                  <select
                    id="staff-arena"
                    value={staffForm.arenaId ?? ''}
                    onChange={(e) =>
                      setStaffForm((prev) => ({
                        ...prev,
                        arenaId: e.target.value || null,
                      }))
                    }
                    disabled={busy}
                    className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:opacity-50"
                  >
                    <option value="">Select arena…</option>
                    {arenas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} (Dohyo {a.number})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {dialogError && (
                <p role="alert" className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
                  {dialogError}
                </p>
              )}
            </form>
          )}
        </Modal>
      )}

      {createdStaff && !staffCreateOpen && (
        <Modal
          title="Staff account created"
          onClose={() => setCreatedStaff(null)}
          footer={<Button onClick={() => setCreatedStaff(null)}>Done</Button>}
        >
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-ink-700">
              The account was created successfully. Share these credentials
              securely with the staff member.
            </p>
            <div className="rounded-lg border border-cream-300 bg-cream-50 p-3 space-y-1 text-sm">
              <div><span className="font-semibold">Email:</span> {createdStaff.email}</div>
              <div><span className="font-semibold">Password:</span> <code className="font-mono">{createdStaff.password}</code></div>
              <div><span className="font-semibold">Role:</span> {createdStaff.role === 'jury' ? 'Jury' : 'Organizer'}</div>
              {createdStaff.arenaId && (
                <div>
                  <span className="font-semibold">Arena:</span>{' '}
                  {arenas.find((a) => a.id === createdStaff.arenaId)?.name}
                </div>
              )}
            </div>
            <p className="text-xs text-amber-700">
              This password is shown only once. If lost, reset it via Supabase
              Auth admin panel.
            </p>
          </div>
        </Modal>
      )}

    </>
  )
}
