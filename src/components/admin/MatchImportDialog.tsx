import { useMemo, useState, type ChangeEvent } from 'react'
import {
  importPhase1Matches,
  type MatchDraft,
  type Phase1Match,
} from '../../data/matches'
import type { Arena } from '../../data/dohyos'
import type { TeamOption } from '../../data/teams'
import {
  MATCH_CSV_TEMPLATE,
  downloadTextFile,
  parseMatchCsv,
} from '../../lib/csv'
import { describeMatchError } from '../../lib/matchErrors'
import {
  PHASE1_TARGET_MATCHES,
  prepareCsvCandidates,
  validateCandidates,
} from '../../lib/phase1Validation'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { MatchIssueList } from './MatchIssueList'

export function MatchImportDialog({
  phaseId,
  teams,
  arenas,
  existingMatches,
  onClose,
  onImported,
}: {
  phaseId: string
  teams: TeamOption[]
  arenas: Arena[]
  existingMatches: Phase1Match[]
  onClose: () => void
  onImported: (count: number) => void
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const parsed = useMemo(() => parseMatchCsv(text), [text])
  const candidates = useMemo(
    () => prepareCsvCandidates(parsed.rows, teams, arenas),
    [arenas, parsed.rows, teams],
  )
  const validation = useMemo(
    () =>
      validateCandidates({
        candidates,
        existing: existingMatches,
        teams,
        arenas,
      }),
    [arenas, candidates, existingMatches, teams],
  )

  const teamNames = useMemo(
    () => new Map(teams.map((team) => [team.id, team.name])),
    [teams],
  )
  const arenaNames = useMemo(
    () => new Map(arenas.map((arena) => [arena.id, arena.name])),
    [arenas],
  )
  const incompleteTeams = useMemo(() => {
    const incomplete: Array<{ id: string; name: string; count: number }> = []
    for (const team of teams) {
      const count = validation.teamCounts.get(team.id) ?? 0
      if (count !== PHASE1_TARGET_MATCHES) {
        incomplete.push({ id: team.id, name: team.name, count })
      }
    }
    return incomplete
  }, [teams, validation.teamCounts])

  const canImport =
    parsed.issues.length === 0 &&
    parsed.rows.length > 0 &&
    validation.errorCount === 0

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setText(await file.text())
    setServerError(null)
    event.target.value = ''
  }

  async function submit() {
    if (!canImport) return
    setBusy(true)
    setServerError(null)

    const drafts: MatchDraft[] = candidates.map((candidate) => ({
      teamAId: candidate.teamAId as string,
      teamBId: candidate.teamBId as string,
      arenaId: candidate.arenaId as string,
      matchOrder: candidate.matchOrder as number,
    }))

    try {
      const count = await importPhase1Matches(phaseId, drafts)
      onImported(count)
    } catch (caught) {
      setServerError(describeMatchError(caught, 'save'))
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Import Phase 1 matches from CSV"
      description="Columns: team_a, team_b, arena, order. Team names must match the Teams page. Arena accepts a name or number. Order is the time slot."
      size="lg"
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !canImport}>
            {busy
              ? 'Importing…'
              : validation.errorCount > 0
                ? `Fix ${validation.errorCount} error${
                    validation.errorCount === 1 ? '' : 's'
                  } first`
                : `Import ${parsed.rows.length} match${
                    parsed.rows.length === 1 ? '' : 'es'
                  }`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="match-csv-file"
              className="text-sm font-semibold text-ink-700"
            >
              CSV file
            </label>
            <input
              id="match-csv-file"
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => void onFile(event)}
              className="mt-1 block w-full text-sm text-ink-700"
            />
          </div>
          <div className="sm:text-right">
            <button
              type="button"
              onClick={() =>
                downloadTextFile(
                  'roboko-phase1-matches-template.csv',
                  MATCH_CSV_TEMPLATE,
                )
              }
              className="text-xs font-semibold text-brand-700 underline decoration-gold-400 decoration-2 underline-offset-2"
            >
              Download template
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="match-csv-text"
            className="text-sm font-semibold text-ink-700"
          >
            Or paste CSV
          </label>
          <textarea
            id="match-csv-text"
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              setServerError(null)
            }}
            rows={7}
            spellCheck={false}
            placeholder={
              'team_a,team_b,arena,order\nTeam A,Team B,Dohyo 1,1\nTeam C,Team D,Dohyo 2,2'
            }
            className="mt-1 block w-full rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 font-mono text-sm text-ink-900 focus:border-brand-600"
          />
        </div>

        {parsed.issues.length > 0 && (
          <div
            role="alert"
            className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm text-brand-800"
          >
            <ul className="space-y-1">
              {parsed.issues.map((item) => (
                <li key={`${item.line}-${item.message}`}>
                  {item.line > 0 ? `Line ${item.line}: ` : ''}
                  {item.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {text.trim() && parsed.issues.length === 0 && parsed.rows.length === 0 && (
          <p className="rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm text-ink-800">
            The header is valid, but there are no data rows.
          </p>
        )}

        {parsed.rows.length > 0 && (
          <>
            <div className="flex flex-wrap gap-2">
              <Badge tone="neutral">{parsed.rows.length} rows</Badge>
              {validation.errorCount > 0 && (
                <Badge tone="red">{validation.errorCount} errors</Badge>
              )}
              {validation.warningCount > 0 && (
                <Badge tone="gold">{validation.warningCount} warnings</Badge>
              )}
              {validation.errorCount === 0 && (
                <Badge tone="gold">Ready to import</Badge>
              )}
            </div>

            <div className="max-h-80 overflow-auto rounded-lg border border-cream-300">
              <table className="min-w-full text-left text-sm">
          <caption className="sr-only">Parsed match import preview</caption>
                <thead className="sticky top-0 bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-bold">Line</th>
                    <th scope="col" className="px-3 py-2 font-bold">Team A</th>
                    <th scope="col" className="px-3 py-2 font-bold">Team B</th>
                    <th scope="col" className="px-3 py-2 font-bold">Arena</th>
                    <th scope="col" className="px-3 py-2 font-bold">Order</th>
                    <th scope="col" className="px-3 py-2 font-bold">Problems</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {validation.rows.map((row) => {
                    const candidate = row.candidate
                    const teamA =
                      (candidate.teamAId
                        ? teamNames.get(candidate.teamAId)
                        : undefined) ??
                      candidate.teamALabel ??
                      '—'
                    const teamB =
                      (candidate.teamBId
                        ? teamNames.get(candidate.teamBId)
                        : undefined) ??
                      candidate.teamBLabel ??
                      '—'
                    const arena =
                      (candidate.arenaId
                        ? arenaNames.get(candidate.arenaId)
                        : undefined) ??
                      candidate.arenaLabel ??
                      '—'

                    return (
                      <tr key={candidate.key}>
                        <td className="px-3 py-2 tabular-nums text-ink-600">
                          {candidate.line}
                        </td>
                        <td className="px-3 py-2 text-ink-900">{teamA || '—'}</td>
                        <td className="px-3 py-2 text-ink-900">{teamB || '—'}</td>
                        <td className="px-3 py-2 text-ink-700">{arena || '—'}</td>
                        <td className="px-3 py-2 tabular-nums text-ink-700">
                          {candidate.orderLabel || '—'}
                        </td>
                        <td className="px-3 py-2 text-xs">
                          {row.errors.length === 0 && row.warnings.length === 0 ? (
                            <span className="font-semibold text-ink-500">OK</span>
                          ) : (
                            <ul className="space-y-1">
                              {row.errors.map((item) => (
                                <li key={item.message} className="font-semibold text-brand-700">
                                  {item.message}
                                </li>
                              ))}
                              {row.warnings.map((item) => (
                                <li key={item.message} className="text-ink-600">
                                  {item.message}
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <MatchIssueList warnings={validation.batchWarnings} />

            {incompleteTeams.length > 0 && (
              <div className="rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm text-ink-800">
                <p className="font-semibold">Team totals after this import</p>
                <ul className="mt-1 max-h-32 space-y-1 overflow-y-auto">
                  {incompleteTeams.map((team) => (
                    <li key={team.id}>
                      {team.name}: {team.count} match
                      {team.count === 1 ? '' : 'es'} (target{' '}
                      {PHASE1_TARGET_MATCHES})
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        {serverError && (
          <p
            role="alert"
            className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800"
          >
            {serverError}
          </p>
        )}
      </div>
    </Modal>
  )
}
