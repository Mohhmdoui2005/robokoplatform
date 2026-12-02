/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useMemo, useState } from 'react'
import { MatchFormDialog } from '../../components/admin/MatchFormDialog'
import { MatchImportDialog } from '../../components/admin/MatchImportDialog'
import { TeamMatchSummary } from '../../components/admin/TeamMatchSummary'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { fetchArenas, type Arena } from '../../data/dohyos'
import {
  deletePhase1Match,
  fetchPhase1Matches,
  fetchPhase1Phase,
  type Phase1Match,
} from '../../data/matches'
import { fetchTeamOptions, type TeamOption } from '../../data/teams'
import { describeMatchError } from '../../lib/matchErrors'
import { useRealtime } from '../../hooks/useRealtime'
import { ConnectionStatus } from '../../components/ui/ConnectionStatus'

export function MatchesPage() {
  const [phaseId, setPhaseId] = useState<string | null>(null)
  const [matches, setMatches] = useState<Phase1Match[]>([])
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [arenas, setArenas] = useState<Arena[]>([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Phase1Match | null>(null)
  const [deleting, setDeleting] = useState<Phase1Match | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [phase, nextTeams, nextArenas] = await Promise.all([
        fetchPhase1Phase(),
        fetchTeamOptions(),
        fetchArenas(),
      ])
      const nextMatches = await fetchPhase1Matches(phase.id)

      setPhaseId(phase.id)
      setTeams(nextTeams)
      setArenas(nextArenas)
      setMatches(nextMatches)
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  // Stable tables list (already memoized)
  const tables = useMemo(
    () => [
      { table: 'matches' },
      { table: 'match_rounds' },
      { table: 'mini_game_scores' },
      { table: 'warnings' },
      { table: 'arenas' },
    ],
    []
  )

  // Realtime - stable deps, only one channel
  const { status, pollCount } = useRealtime({
    channelName: 'admin-matches',
    tables,
    onChange: loadData,
    pollingInterval: 10000,
    debug: false,
  })

  const teamNames = useMemo(
    () => new Map(teams.map((team) => [team.id, team.name])),
    [teams],
  )
  const arenaNames = useMemo(
    () => new Map(arenas.map((arena) => [arena.id, arena.name])),
    [arenas],
  )
  const arenaNumbers = useMemo(
    () => new Map(arenas.map((arena) => [arena.id, arena.number])),
    [arenas],
  )

  const sortedMatches = useMemo(
    () =>
      [...matches].sort((left, right) => {
        if (left.matchOrder !== right.matchOrder) {
          return left.matchOrder - right.matchOrder
        }
        return (
          (arenaNumbers.get(left.arenaId ?? '') ?? 99) -
          (arenaNumbers.get(right.arenaId ?? '') ?? 99)
        )
      }),
    [arenaNumbers, matches],
  )

  const oddTeams = teams.length > 0 && teams.length % 2 !== 0

  function openAdd() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(match: Phase1Match) {
    setEditing(match)
    setFormOpen(true)
  }

  function closeForm() {
    setFormOpen(false)
    setEditing(null)
  }

  function handleSaved() {
    const wasEditing = Boolean(editing)
    closeForm()
    setNotice(wasEditing ? 'Match updated.' : 'Match added.')
    void loadData()
  }

  async function confirmDelete() {
    if (!deleting) return
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await deletePhase1Match(deleting.id)
      setDeleting(null)
      setDeleteBusy(false)
      setNotice('Match deleted.')
      void loadData()
    } catch (caught) {
      setDeleteError(describeMatchError(caught, 'delete'))
      setDeleteBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Phase 1 matches"
        description="Create, edit, and delete pairings by hand or import them from CSV. The app never generates or rearranges pairings."
        actions={<ConnectionStatus status={status} pollCount={pollCount} />}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={openAdd} disabled={!phaseId || teams.length < 2}>
          Add match
        </Button>
        <Button
          variant="secondary"
          onClick={() => setImportOpen(true)}
          disabled={!phaseId}
        >
          Import CSV
        </Button>
        <div className="ml-auto flex flex-wrap gap-2">
          <Badge tone="neutral">
            {matches.length} match{matches.length === 1 ? '' : 'es'}
          </Badge>
          <Badge tone="neutral">{teams.length} teams</Badge>
          <Badge tone="gold">Target 3 each</Badge>
        </div>
      </div>

      {notice && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800"
        >
          {notice}
        </p>
      )}

      {oddTeams && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-gold-500/60 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800"
        >
          Odd team count ({teams.length}). Every team cannot play exactly 3
          matches; at least one team will have fewer.
        </p>
      )}

      {loading && <LoadingState label="Loading Phase 1 matches…" className="py-12" />}

      {!loading && error && (
        <ErrorState
          title="Phase 1 matches not loaded"
          message={error}
          onRetry={() => void loadData()}
          className="mt-4"
        />
      )}

      {!loading && !error && (
        <>
          {matches.length === 0 ? (
            <Card className="mt-4">
              <p className="text-sm leading-relaxed text-ink-600">
                No Phase 1 matches yet. Add one by hand, or import a CSV with
                team_a, team_b, arena, and order.
              </p>
              {teams.length < 2 && (
                <p className="mt-2 text-sm leading-relaxed text-ink-600">
                  Add at least two teams before creating matches.
                </p>
              )}
            </Card>
          ) : (
            <div className="mt-4 overflow-x-auto rounded-xl border border-cream-300 bg-cream-50">
              <table className="min-w-full text-left text-sm">
          <caption className="sr-only">Phase 1 match schedule</caption>
                <thead className="bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
                  <tr>
                    <th scope="col" className="px-3 py-3 font-bold">Slot</th>
                    <th scope="col" className="px-3 py-3 font-bold">Arena</th>
                    <th scope="col" className="px-3 py-3 font-bold">Team A</th>
                    <th scope="col" className="px-3 py-3 font-bold">Team B</th>
                    <th scope="col" className="px-3 py-3 font-bold">Status</th>
                    <th scope="col" className="px-3 py-3 text-right font-bold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {sortedMatches.map((match) => (
                    <tr key={match.id}>
                      <td className="px-3 py-3 tabular-nums text-ink-700">
                        {match.matchOrder}
                      </td>
                      <td className="px-3 py-3 text-ink-700">
                        {match.arenaId
                          ? arenaNames.get(match.arenaId) ?? 'Unknown arena'
                          : 'Unassigned'}
                      </td>
                      <td className="px-3 py-3 font-semibold text-ink-900">
                        {teamNames.get(match.teamAId) ?? 'Unknown team'}
                      </td>
                      <td className="px-3 py-3 font-semibold text-ink-900">
                        {teamNames.get(match.teamBId) ?? 'Unknown team'}
                      </td>
                      <td className="px-3 py-3">
                        <StatusBadge status={match.status} />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => openEdit(match)}>
                            Edit
                          </Button>
                          <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => {
                            setDeleteError(null)
                            setDeleting(match)
                          }}>
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <TeamMatchSummary teams={teams} matches={matches} />

          <p className="mt-3 text-xs leading-relaxed text-ink-500">
            Deleting a match is refused when it already has rounds, scores, or
            warnings. Withdrawing a team is the way to keep finished results.
          </p>
        </>
      )}

      {formOpen && phaseId && (
        <MatchFormDialog
          key={editing?.id ?? 'new'}
          phaseId={phaseId}
          teams={teams}
          arenas={arenas}
          existingMatches={matches}
          match={editing}
          onClose={closeForm}
          onSaved={handleSaved}
        />
      )}

      {importOpen && phaseId && (
        <MatchImportDialog
          phaseId={phaseId}
          teams={teams}
          arenas={arenas}
          existingMatches={matches}
          onClose={() => setImportOpen(false)}
          onImported={(count) => {
            setImportOpen(false)
            setNotice(
              `${count} match${count === 1 ? '' : 'es'} imported.`,
            )
            void loadData()
          }}
        />
      )}

      {deleting && (
        <Modal
          title="Delete this match?"
          description="This cannot be undone."
          onClose={deleteBusy ? () => undefined : () => setDeleting(null)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => setDeleting(null)}
                disabled={deleteBusy}
              >
                Cancel
              </Button>
              <Button onClick={() => void confirmDelete()} disabled={deleteBusy}>
                {deleteBusy ? 'Deleting…' : 'Delete match'}
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <p className="text-sm leading-relaxed text-ink-700">
              {teamNames.get(deleting.teamAId) ?? 'Unknown team'} vs{' '}
              {teamNames.get(deleting.teamBId) ?? 'Unknown team'} in{' '}
              {deleting.arenaId
                ? arenaNames.get(deleting.arenaId) ?? 'an unknown arena'
                : 'an unassigned arena'}{' '}
              at slot {deleting.matchOrder}.
            </p>
            <p className="text-sm leading-relaxed text-ink-600">
              A match that already has rounds, scores, or warnings cannot be
              deleted.
            </p>
            {deleting.status !== 'scheduled' && (
              <p className="rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm text-ink-800">
                This match is already {deleting.status.replace('_', ' ')}.
                Deletion will be refused if results exist.
              </p>
            )}
            {deleteError && (
              <p
                role="alert"
                className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800"
              >
                {deleteError}
              </p>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
