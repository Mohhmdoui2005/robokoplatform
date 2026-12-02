/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { CredentialSheet, type CredentialRow } from '../../components/admin/CredentialSheet'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { AdminApiError } from '../../data/adminApi'
import {
  createTeam,
  deleteTeam,
  fetchAdminTeams,
  importTeams,
  updateTeam,
  withdrawTeam,
  type AdminTeam,
  type CreatedTeam,
  type ImportResult,
  type WithdrawResult,
} from '../../data/teams'
import {
  CSV_TEMPLATE,
  downloadTextFile,
  parseTeamCsv,
} from '../../lib/csv'
import type { TeamStatus } from '../../types'

const statusStyles: Record<TeamStatus, { label: string; tone: BadgeTone }> = {
  registered: { label: 'Registered', tone: 'neutral' },
  present: { label: 'Checked in', tone: 'gold' },
  inspected: { label: 'Inspected', tone: 'gold' },
  failed_inspection: { label: 'Inspection failed', tone: 'softRed' },
  absent: { label: 'Absent', tone: 'softRed' },
  withdrawn: { label: 'Withdrawn', tone: 'ink' },
  disqualified: { label: 'Disqualified', tone: 'red' },
}

function describeError(error: unknown): string {
  if (error instanceof AdminApiError) return error.message
  if (error instanceof Error) return error.message
  return 'Something went wrong. Try again.'
}

function AddTeamDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (created: CreatedTeam) => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!name.trim()) {
      setError('Enter a team name.')
      return
    }

    setBusy(true)
    try {
      onCreated(await createTeam(name.trim()))
    } catch (caught) {
      setError(describeError(caught))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Add team"
      description="A login is created with a generated code and 6-digit PIN. You can print it straight away."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="add-team-form" disabled={busy}>
            {busy ? 'Creating…' : 'Create team'}
          </Button>
        </>
      }
    >
      <form id="add-team-form" className="space-y-4" onSubmit={submit}>
        <div>
          <label
            htmlFor="new-team-name"
            className="text-sm font-semibold text-ink-700"
          >
            Team name
          </label>
          <input
            id="new-team-name"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Team name"
            className="mt-1 block min-h-11 w-full rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-base text-ink-900 focus:border-brand-600"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}

function EditTeamDialog({
  team,
  onClose,
  onSaved,
}: {
  team: AdminTeam
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(team.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    if (!name.trim()) {
      setError('Enter a team name.')
      return
    }

    setBusy(true)
    try {
      await updateTeam(team.id, name.trim())
      onSaved()
    } catch (caught) {
      setError(describeError(caught))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Edit team"
      description="The login code and PIN do not change. Renaming updates the team and its login label."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="edit-team-form" disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </Button>
        </>
      }
    >
      <form id="edit-team-form" className="space-y-4" onSubmit={submit}>
        <div>
          <label
            htmlFor="edit-team-name"
            className="text-sm font-semibold text-ink-700"
          >
            Team name
          </label>
          <input
            id="edit-team-name"
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-base text-ink-900 focus:border-brand-600"
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}

function RemoveTeamDialog({
  team,
  onClose,
  onDeleted,
}: {
  team: AdminTeam
  onClose: () => void
  onDeleted: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await deleteTeam(team.id)
      onDeleted()
    } catch (caught) {
      setError(describeError(caught))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Remove ${team.name}?`}
      description="This deletes the team and its login. It cannot be undone."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={remove} disabled={busy}>
            {busy ? 'Removing…' : 'Delete team'}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-ink-600">
        This team has no matches, so deleting it keeps the competition history
        intact.
      </p>
      {error && (
        <p role="alert" className="mt-3 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
          {error}
        </p>
      )}
    </Modal>
  )
}

function StatusDialog({
  team,
  onClose,
  onDone,
}: {
  team: AdminTeam
  onClose: () => void
  onDone: (status: 'withdrawn' | 'disqualified', result: WithdrawResult) => void
}) {
  const [status, setStatus] = useState<'withdrawn' | 'disqualified'>('withdrawn')
  const [preview, setPreview] = useState<WithdrawResult | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function requestPreview() {
    setBusy(true)
    setError(null)
    try {
      const result = await withdrawTeam(team.id, status, false)
      if (result.needs_confirmation) {
        setPreview(result)
        setBusy(false)
      } else {
        onDone(status, result)
      }
    } catch (caught) {
      setError(describeError(caught))
      setBusy(false)
    }
  }

  async function apply() {
    setBusy(true)
    setError(null)
    try {
      onDone(status, await withdrawTeam(team.id, status, true))
    } catch (caught) {
      setError(describeError(caught))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={preview ? 'Confirm the results decision' : 'Withdraw or disqualify team'}
      description={preview ? undefined : `${team.name} will stop competing.`}
      onClose={busy ? () => undefined : onClose}
      footer={
        preview ? (
          <>
            <Button variant="ghost" onClick={() => setPreview(null)} disabled={busy}>
              Back
            </Button>
            <Button onClick={apply} disabled={busy}>
              {busy ? 'Applying…' : 'Keep results and apply'}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={requestPreview} disabled={busy}>
              {busy ? 'Checking…' : team.hasMatches ? 'Continue' : 'Apply status'}
            </Button>
          </>
        )
      }
    >
      {!preview ? (
        <div className="space-y-4">
          <fieldset>
            <legend className="text-sm font-semibold text-ink-700">
              New status
            </legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {(['withdrawn', 'disqualified'] as const).map((value) => (
                <label
                  key={value}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border-2 px-3 py-2 text-sm font-semibold ${
                    status === value
                      ? 'border-brand-600 bg-brand-100/60 text-brand-800'
                      : 'border-cream-300 text-ink-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="team-status"
                    value={value}
                    checked={status === value}
                    onChange={() => setStatus(value)}
                  />
                  {value === 'withdrawn' ? 'Withdrawn' : 'Disqualified'}
                </label>
              ))}
            </div>
          </fieldset>

          <p className="text-sm leading-relaxed text-ink-600">
            Finished matches keep their results. Every unplayed match becomes a
            no-show for {team.name}: the opponent wins 3 points, and both teams
            score 0 mini-game points. You will confirm the exact counts next.
          </p>

          {team.hasMatches && (
            <p className="rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800">
              This team has {team.matchesPlayed} finished and{' '}
              {team.matchesUnplayed} unplayed match
              {team.matchesUnplayed === 1 ? '' : 'es'}.
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-700">
            Applying this keeps the results that were already played and records
            walkovers for the rest.
          </p>
          <ul className="space-y-2 text-sm leading-relaxed text-ink-700">
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-gold-400" />
              {preview.finished_kept} finished match
              {preview.finished_kept === 1 ? '' : 'es'} keep their results.
            </li>
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand-600" />
              {preview.walkovers} unplayed match
              {preview.walkovers === 1 ? '' : 'es'} become no-shows for{' '}
              {team.name}; each opponent gets 3 points and the mini-game is 0–0.
            </li>
          </ul>
          <p className="text-xs leading-relaxed text-ink-500">
            This decision is recorded in the audit log.
          </p>
          {error && (
            <p role="alert" className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}

function ImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void
  onImported: () => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [results, setResults] = useState<ImportResult[] | null>(null)

  const parsed = useMemo(() => parseTeamCsv(text), [text])
  const successes = useMemo(
    () => (results ?? []).filter((row): row is Extract<ImportResult, { ok: true }> => row.ok),
    [results],
  )
  const failures = useMemo(
    () => (results ?? []).filter((row): row is Extract<ImportResult, { ok: false }> => !row.ok),
    [results],
  )

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setText(await file.text())
    setResults(null)
    setError(null)
    event.target.value = ''
  }

  async function submit() {
    if (parsed.rows.length === 0) return
    setBusy(true)
    setError(null)
    try {
      const response = await importTeams(
        parsed.rows.map((row) => ({ name: row.name, code: row.code })),
      )
      setResults(response.results)
      onImported()
    } catch (caught) {
      setError(describeError(caught))
    } finally {
      setBusy(false)
    }
  }

  const credentialRows: CredentialRow[] = successes.map((row) => ({
    name: row.name,
    code: row.code,
    pin: row.pin,
  }))

  return (
    <Modal
      title={results ? 'Import results' : 'Import teams from CSV'}
      description={
        results
          ? undefined
          : 'Header row required: name, and optionally code. Names and codes must be unique.'
      }
      size="lg"
      onClose={busy ? () => undefined : onClose}
      footer={
        results ? (
          <Button onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              onClick={submit}
              disabled={busy || parsed.rows.length === 0}
            >
              {busy
                ? 'Importing…'
                : `Import ${parsed.rows.length} team${
                    parsed.rows.length === 1 ? '' : 's'
                  }`}
            </Button>
          </>
        )
      }
    >
      {results ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Badge tone="gold">{successes.length} created</Badge>
            {failures.length > 0 && (
              <Badge tone="red">{failures.length} failed</Badge>
            )}
          </div>

          {failures.length > 0 && (
            <ul className="space-y-2 rounded-lg border border-brand-600/30 bg-brand-100/40 px-3 py-2 text-sm text-brand-800">
              {failures.map((row) => (
                <li key={`${row.index}-${row.name}`}>
                  <span className="font-semibold">{row.name || `Row ${row.index + 1}`}:</span>{' '}
                  {row.error.message}
                </li>
              ))}
            </ul>
          )}

          {credentialRows.length > 0 && (
            <CredentialSheet
              title="Imported team logins"
              rows={credentialRows}
              note="Teams sign in with the code and 6-digit PIN. Print this sheet before closing."
            />
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label
              htmlFor="csv-file"
              className="text-sm font-semibold text-ink-700"
            >
              CSV file
            </label>
            <input
              id="csv-file"
              type="file"
              accept=".csv,text/csv"
              onChange={onFile}
              className="mt-1 block w-full text-sm text-ink-700"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="csv-text"
                className="text-sm font-semibold text-ink-700"
              >
                Or paste CSV
              </label>
              <button
                type="button"
                onClick={() =>
                  downloadTextFile('roboko-teams-template.csv', CSV_TEMPLATE)
                }
                className="text-xs font-semibold text-brand-700 underline decoration-gold-400 decoration-2 underline-offset-2"
              >
                Download template
              </button>
            </div>
            <textarea
              id="csv-text"
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setResults(null)
              }}
              rows={7}
              spellCheck={false}
              placeholder={'name,code\nSHOGUN-01,\nSAMURAI-02,samurai-02'}
              className="mt-1 block w-full rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 font-mono text-sm text-ink-900 focus:border-brand-600"
            />
          </div>

          {text.trim() && (
            <div className="space-y-2 text-sm">
              <p className="font-semibold text-ink-800">
                {parsed.rows.length} valid row
                {parsed.rows.length === 1 ? '' : 's'}
                {parsed.issues.length > 0
                  ? `, ${parsed.issues.length} issue${
                      parsed.issues.length === 1 ? '' : 's'
                    }`
                  : ''}
              </p>
              {parsed.issues.length > 0 && (
                <ul className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-brand-600/30 bg-brand-100/40 px-3 py-2 text-brand-800">
                  {parsed.issues.slice(0, 12).map((issue) => (
                    <li key={`${issue.line}-${issue.message}`}>
                      Line {issue.line}: {issue.message}
                    </li>
                  ))}
                  {parsed.issues.length > 12 && (
                    <li>…and {parsed.issues.length - 12} more.</li>
                  )}
                </ul>
              )}
            </div>
          )}

          {error && (
            <p role="alert" className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}

export function TeamsPage() {
  const [teams, setTeams] = useState<AdminTeam[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [addOpen, setAddOpen] = useState(false)
  const [editTeam, setEditTeam] = useState<AdminTeam | null>(null)
  const [removeTeam, setRemoveTeam] = useState<AdminTeam | null>(null)
  const [statusTeam, setStatusTeam] = useState<AdminTeam | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [credentials, setCredentials] = useState<{
    title: string
    rows: CredentialRow[]
  } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setTeams(await fetchAdminTeams())
    } catch (caught) {
      setError(describeError(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function handleCreated(created: CreatedTeam) {
    setAddOpen(false)
    setNotice(`${created.name} was created with a generated login.`)
    setCredentials({
      title: 'New team login',
      rows: [{ name: created.name, code: created.code, pin: created.pin }],
    })
    void load()
  }

  const accountCount = teams.filter((team) => team.hasAccount).length
  const matchCount = teams.filter((team) => team.hasMatches).length

  return (
    <>
      <PageHeader
        title="Teams"
        description="Add, rename, withdraw, and remove teams. Each team login has a code and a 6-digit PIN."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => setAddOpen(true)}>Add team</Button>
        <Button variant="secondary" onClick={() => setImportOpen(true)}>
          Import CSV
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Badge tone="neutral">{teams.length} teams</Badge>
          <Badge tone="gold">{accountCount} logins</Badge>
          <Badge tone="softRed">{matchCount} with matches</Badge>
        </div>
      </div>

      {notice && (
        <p role="status" className="mt-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800">
          {notice}
        </p>
      )}

      {loading && <LoadingState label="Loading teams…" className="py-12" />}

      {!loading && error && (
        <ErrorState
          title="Teams not loaded"
          message={error}
          onRetry={() => void load()}
          className="mt-4"
        />
      )}

      {!loading && !error && teams.length === 0 && (
        <Card className="mt-4">
          <p className="text-sm leading-relaxed text-ink-600">
            No teams yet. Add one, or import a CSV to create several at once.
          </p>
        </Card>
      )}

      {!loading && !error && teams.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-xl border border-cream-300 bg-cream-50">
          <table className="min-w-full text-left text-sm">
          <caption className="sr-only">All teams</caption>
            <thead className="bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
              <tr>
                <th scope="col" className="px-3 py-3 font-bold">Team</th>
                <th scope="col" className="px-3 py-3 font-bold">Status</th>
                <th scope="col" className="px-3 py-3 font-bold">Login</th>
                <th scope="col" className="px-3 py-3 font-bold">Matches</th>
                <th scope="col" className="px-3 py-3 text-right font-bold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {teams.map((team) => {
                const style = statusStyles[team.status]
                return (
                  <tr key={team.id}>
                    <td className="px-3 py-3">
                      <p className="font-semibold text-ink-900">{team.name}</p>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={style.tone}>{style.label}</Badge>
                    </td>
                    <td className="px-3 py-3 font-mono text-xs uppercase text-ink-700">
                      {team.loginCode ?? (team.hasAccount ? 'Manual login' : 'No login')}
                    </td>
                    <td className="px-3 py-3 text-xs text-ink-600">
                      {team.hasMatches ? (
                        <>
                          {team.matchesPlayed} played
                          <span aria-hidden="true"> · </span>
                          {team.matchesUnplayed} unplayed
                        </>
                      ) : (
                        'No matches'
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => setEditTeam(team)}>
                          Edit
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setStatusTeam(team)}>
                          Withdraw…
                        </Button>
                        {!team.hasMatches && (
                          <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => setRemoveTeam(team)}>
                            Remove
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-3 text-xs leading-relaxed text-ink-500">
        Teams with matches cannot be deleted. Withdrawing keeps finished results
        and records every unplayed match as a walkover for the opponent.
      </p>

      {addOpen && (
        <AddTeamDialog
          onClose={() => setAddOpen(false)}
          onCreated={handleCreated}
        />
      )}

      {editTeam && (
        <EditTeamDialog
          team={editTeam}
          onClose={() => setEditTeam(null)}
          onSaved={() => {
            setEditTeam(null)
            setNotice('Team updated.')
            void load()
          }}
        />
      )}

      {removeTeam && (
        <RemoveTeamDialog
          team={removeTeam}
          onClose={() => setRemoveTeam(null)}
          onDeleted={() => {
            setRemoveTeam(null)
            setNotice('Team and login removed.')
            void load()
          }}
        />
      )}

      {statusTeam && (
        <StatusDialog
          team={statusTeam}
          onClose={() => setStatusTeam(null)}
          onDone={(status, result) => {
            setStatusTeam(null)
            setNotice(
              `${status === 'withdrawn' ? 'Team withdrawn' : 'Team disqualified'}. ` +
                `${result.finished_kept} finished match${
                  result.finished_kept === 1 ? '' : 'es'
                } kept, ${result.walkovers} walkover${
                  result.walkovers === 1 ? '' : 's'
                } recorded.`,
            )
            void load()
          }}
        />
      )}

      {importOpen && (
        <ImportDialog
          onClose={() => setImportOpen(false)}
          onImported={() => {
            setNotice('Teams imported. Review the results before closing.')
            void load()
          }}
        />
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
            note="Print this sheet now. The codes and PINs are stored and can be exported again from Accounts."
          />
        </Modal>
      )}
    </>
  )
}
