/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { Tabs, TabList, TabTrigger, TabContent } from '../../components/ui/Tabs'
import {
  buildDohyoLiveView,
  fetchDashboardState,
  filterMatches,
  type DashboardMatch,
  type DashboardPhase,
  type DashboardState,
  type DohyoLiveView,
  type MatchesFilter,
  type UnresolvedTie,
} from '../../data/dashboard'
import {
  createGroupMatches,
  createKnockoutBracket,
  createPlayoffMatch,
  deleteMiniGameScore,
  deleteRound,
  deleteWarning,
  fetchMatchWithResults,
  getPhaseId,
  lockGroupDraw,
  lockKnockoutBracket,
  lockPhase1,
  previewGroupDraw,
  upsertRound,
  upsertMiniGameScore,
  insertWarning,
  updateMatchBasics,
  setSpecialOutcome,
  clearSpecialOutcome,
  type RoundInput,
  type WarningInput,
  type SpecialOutcomeInput,
} from '../../data/adminActions'
import { type TeamOption } from '../../data/teams'
import { type Arena } from '../../data/dohyos'

// --- INLINE COMPONENTS ---

function DohyoLiveRow({ view }: { view: DohyoLiveView }) {
  const current = view.currentMatch
  const next = view.nextMatch
  return (
    <li className="py-4 flex items-center gap-4">
      <div className="w-24 font-mono text-sm text-ink-500">
        {view.arena.name}
      </div>
      <div className="flex-1 min-w-0">
        {current ? (
          <div className="text-sm">
            <span className="font-medium text-ink-900">
              {current.teamAId} vs {current.teamBId}
            </span>
            <span className="ml-2 text-ink-500">({current.status})</span>
          </div>
        ) : (
          <span className="text-sm text-ink-400">Idle</span>
        )}
        {next && (
          <div className="text-xs text-ink-500 mt-0.5">
            Next: {next.teamAId} vs {next.teamBId}
          </div>
        )}
      </div>
    </li>
  )
}

function DohyoLiveViewCard({ dohyoViews }: { dohyoViews: DohyoLiveView[] }) {
  return (
    <Card
      title="Dohyo floor"
      description="What each dohyo is running now and next."
    >
      {dohyoViews.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-600">
          No dohyos configured yet.
        </p>
      ) : (
        <ol className="divide-y divide-cream-200">
          {dohyoViews.map((view) => (
            <DohyoLiveRow key={view.arena.id} view={view} />
          ))}
        </ol>
      )}
    </Card>
  )
}

function MatchesTable({
  matches,
  teams,
  arenas,
  filter,
  onFilterChange,
  onEditMatch,
}: {
  matches: DashboardMatch[]
  teams: TeamOption[]
  arenas: Arena[]
  filter: MatchesFilter
  onFilterChange: (f: MatchesFilter) => void
  onEditMatch: (m: DashboardMatch) => void
}) {
  const filtered = useMemo(() => filterMatches(matches, teams, filter), [matches, teams, filter])
  const teamMap = useMemo(() => new Map(teams.map(t => [t.id, t.name])), [teams])
  const arenaMap = useMemo(() => new Map(arenas.map(a => [a.id, a.name])), [arenas])

  const handleArenaChange = (value: string) => onFilterChange({ ...filter, arenaId: value || 'all' })
  const handlePhaseChange = (value: string) => onFilterChange({ ...filter, phaseKey: (value as MatchesFilter['phaseKey']) || 'all' })
  const handleStatusChange = (value: string) => onFilterChange({ ...filter, status: value || 'all' })

  return (
    <Card>
      <div className="p-4 border-b border-cream-200 flex flex-wrap gap-2 items-center">
        <select
          value={filter.arenaId || ''}
          onChange={e => handleArenaChange(e.target.value)}
          className="rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm"
        >
          <option value="">All dohyos</option>
          {arenas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select
          value={filter.phaseKey ?? ''}
          onChange={e => handlePhaseChange(e.target.value)}
          className="rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm"
        >
          <option value="all">All phases</option>
          <option value="phase_1">Phase 1</option>
          <option value="group">Groups</option>
          <option value="knockout">Knockout</option>
        </select>
        <select
          value={filter.status ?? ''}
          onChange={e => handleStatusChange(e.target.value)}
          className="rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm"
        >
          <option value="all">All statuses</option>
          <option value="scheduled">Scheduled</option>
          <option value="in_progress">In progress</option>
          <option value="finished">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs font-semibold text-ink-500 uppercase border-b border-cream-200 bg-cream-50">
            <tr>
              <th className="px-3 py-2">Order</th>
              <th className="px-3 py-2">Dohyo</th>
              <th className="px-3 py-2">Phase</th>
              <th className="px-3 py-2">Team A</th>
              <th className="px-3 py-2">Team B</th>
              <th className="px-3 py-2">Status</th>
              <th className="px-3 py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-ink-400">No matches found</td>
              </tr>
            ) : (
              filtered.map(match => (
                <tr key={match.id}>
                  <td className="px-3 py-3 font-mono text-ink-700">#{match.matchOrder}</td>
                  <td className="px-3 py-3 text-ink-600">{match.arenaId ? arenaMap.get(match.arenaId) ?? '—' : '—'}</td>
                  <td className="px-3 py-3">
                    <Badge tone={match.phaseKey === 'phase_1' ? 'gold' : match.phaseKey === 'group' ? 'gold' : 'softRed'}>
                      {match.phaseKey.replace('_', ' ')}
                    </Badge>
                  </td>
                  <td className="px-3 py-3 font-medium text-ink-900">{teamMap.get(match.teamAId) ?? match.teamAId}</td>
                  <td className="px-3 py-3 font-medium text-ink-900">{teamMap.get(match.teamBId) ?? match.teamBId}</td>
                  <td className="px-3 py-3">
                    <StatusBadge status={match.status as 'scheduled' | 'called' | 'in_progress' | 'finished'} />
                  </td>
                  <td className="px-3 py-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => onEditMatch(match)}>Edit</Button>
                    <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => {}}>Delete</Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function TeamsTable({ teams }: { teams: TeamOption[] }) {
  return (
    <Card>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs font-semibold text-ink-500 uppercase border-b border-cream-200 bg-cream-50">
            <tr>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200">
            {teams.length === 0 ? (
              <tr>
                <td colSpan={2} className="px-3 py-8 text-center text-ink-400">No teams</td>
              </tr>
            ) : (
              teams.map(team => (
                <tr key={team.id}>
                  <td className="px-3 py-3 font-medium text-ink-900">{team.name}</td>
                  <td className="px-3 py-3">
                    <Badge tone={team.status === 'present' || team.status === 'inspected' ? 'gold' : 'neutral'}>
                      {team.status.replace('_', ' ')}
                    </Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function StandingsTable({
  standings,
  title,
}: {
  standings: DashboardState['standings']['phase_1']['standings']
  title: string
}) {
  return (
    <Card title={title}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs font-semibold text-ink-500 uppercase border-b border-cream-200 bg-cream-50">
            <tr>
              <th className="px-3 py-2 w-12">Rank</th>
              <th className="px-3 py-2">Team</th>
              <th className="px-3 py-2 text-center">Pts</th>
              <th className="px-3 py-2 text-center">Mini-games</th>
              <th className="px-3 py-2 text-center">Warnings</th>
              <th className="px-3 py-2 text-center">Played</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-cream-200">
            {standings.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-ink-400">No standings data</td>
              </tr>
            ) : (
              standings.map((row, i) => (
                <tr key={row.teamId}>
                  <td className="px-3 py-3 font-mono font-bold text-ink-700">{i + 1}</td>
                  <td className="px-3 py-3 font-medium text-ink-900">{row.teamName ?? row.teamId}</td>
                  <td className="px-3 py-3 text-center font-semibold text-ink-900 tabular-nums">{row.points}</td>
                  <td className="px-3 py-3 text-center text-ink-600">{row.miniGamePoints}</td>
                  <td className="px-3 py-3 text-center text-ink-600">{row.warnings}</td>
                  <td className="px-3 py-3 text-center text-ink-600">{row.matchesPlayed}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function UnresolvedTiesList({ ties, teams, onCreatePlayoff }: { ties: UnresolvedTie[]; teams: TeamOption[]; onCreatePlayoff: (teamAId: string, teamBId: string) => void }) {
  const teamMap = useMemo(() => new Map(teams.map(t => [t.id, t.name])), [teams])
  return (
    <Card title="Unresolved ties" description="Teams tied on points, mini-games, and warnings. Create a playoff match to resolve.">
      {ties.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-600">No unresolved ties</p>
      ) : (
        <ul className="divide-y divide-cream-200 max-h-96 overflow-y-auto">
          {ties.map(tie => (
            <li key={tie.rank} className="py-3 flex items-center justify-between">
              <span className="text-sm text-ink-700">
                Rank {tie.rank}: {tie.teamIds.map(id => teamMap.get(id) ?? id).join(' vs ')}
                {tie.touchesCutoff && <span className="ml-2 text-xs text-softRed">(touches cutoff)</span>}
              </span>
              {tie.teamIds.length === 2 && (
                <Button size="sm" variant="secondary" onClick={() => onCreatePlayoff(tie.teamIds[0], tie.teamIds[1])}>
                  Create Playoff
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function AuditLogList({ entries }: { entries: DashboardState['auditLog'] }) {
  return (
    <Card title="Audit log" description="Recent administrative actions.">
      {entries.length === 0 ? (
        <p className="py-8 text-center text-sm text-ink-600">No audit entries</p>
      ) : (
        <ul className="divide-y divide-cream-200 max-h-96 overflow-y-auto">
          {entries.map((entry, i) => (
            <li key={i} className="py-2 px-3 text-sm">
              <span className="font-mono text-ink-400 mr-2">{new Date(entry.createdAt).toLocaleTimeString()}</span>
              <span className="font-medium text-ink-700">{entry.action}</span>
              <span className="text-ink-500 ml-2">{entry.entityType} #{entry.entityId}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

// --- CONFIRMATION DIALOGS ---

function ConfirmDialog({
  title,
  description,
  onConfirm,
  onCancel,
  confirmLabel = 'Confirm',
  variant = 'primary',
  busy = false,
  danger = false,
}: {
  title: string
  description: React.ReactNode
  onConfirm: () => void
  onCancel: () => void
  confirmLabel?: string
  variant?: 'primary' | 'secondary' | 'ghost'
  busy?: boolean
  danger?: boolean
}) {
  return (
    <Modal
      title={title}
      description={description}
      onClose={onCancel}
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button
            variant={danger ? 'primary' : variant}
            onClick={onConfirm}
            disabled={busy}
            className={danger ? 'bg-brand-600 hover:bg-brand-700' : ''}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </>
      }
    >
      {description}
    </Modal>
  )
}

// --- MATCH EDIT DIALOG ---

type MatchEditDialogProps = {
  match: DashboardMatch
  teams: TeamOption[]
  arenas: Arena[]
  onClose: () => void
  onSaved: () => void
}

function MatchEditDialog({ match, teams, arenas, onClose, onSaved }: MatchEditDialogProps) {
  const [activeTab, setActiveTab] = useState<'basics' | 'rounds' | 'scores' | 'warnings' | 'special'>('basics')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Basics form state
  const [basicsForm, setBasicsForm] = useState({
    arenaId: match.arenaId ?? '',
    status: match.status,
    teamAId: match.teamAId,
    teamBId: match.teamBId,
    matchOrder: match.matchOrder,
  })

  // Rounds state
  const [rounds, setRounds] = useState<Array<{ roundNumber: number; outcome: 'win_a' | 'win_b' | 'draw'; isSuddenDeath: boolean; reason?: string | null }>>([])
  const [loadingRounds, setLoadingRounds] = useState(true)
  const [editingRound, setEditingRound] = useState<number | null>(null)
  const [roundForm, setRoundForm] = useState<RoundInput>({ roundNumber: 1, outcome: 'win_a', isSuddenDeath: false })

  // Mini-game scores state
  const [miniGameScores, setMiniGameScores] = useState<Array<{ teamId: string; points: number }>>([])
  const [loadingScores, setLoadingScores] = useState(true)

  // Warnings state
  const [warnings, setWarnings] = useState<Array<{ id: string; teamId: string; reason: string; note?: string | null; roundId?: string | null }>>([])
  const [loadingWarnings, setLoadingWarnings] = useState(true)
  const [addingWarning, setAddingWarning] = useState(false)
  const [warningForm, setWarningForm] = useState<WarningInput>({ teamId: '', reason: '', note: '' })

  // Special outcome state
  const [specialOutcome, setSpecialOutcomeState] = useState<SpecialOutcomeInput | null>(null)
  const [loadingSpecial, setLoadingSpecial] = useState(true)

  const teamMap = useMemo(() => new Map(teams.map(t => [t.id, t.name])), [teams])

  // Load match details on mount
  useEffect(() => {
    let mounted = true
    async function load() {
      try {
        const data = await fetchMatchWithResults(match.id)
        if (!mounted) return
        setRounds(data.rounds.map(r => ({
          roundNumber: r.round_number,
          outcome: r.outcome,
          isSuddenDeath: r.is_sudden_death,
          reason: r.reason,
        })))
        setMiniGameScores(data.miniGameScores.map(s => ({ teamId: s.team_id, points: s.points })))
        setWarnings(data.warnings.map(w => ({ id: w.id, teamId: w.team_id, reason: w.reason, note: w.note, roundId: w.round_id })))
        // Check for special outcome from match data
        if (data.match?.special_outcome) {
          setSpecialOutcomeState({
            type: data.match.special_outcome,
            teamId: data.match.special_outcome_team_id,
            awardedPointsA: data.match.awarded_points_a,
            awardedPointsB: data.match.awarded_points_b,
          })
        }
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Failed to load match details')
      } finally {
        if (mounted) {
          setLoadingRounds(false)
          setLoadingScores(false)
          setLoadingWarnings(false)
          setLoadingSpecial(false)
        }
      }
    }
    load()
    return () => { mounted = false }
  }, [match.id])

  // Handlers
  async function handleBasicsSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await updateMatchBasics(match.id, {
        arenaId: basicsForm.arenaId || null,
        status: basicsForm.status,
        teamAId: basicsForm.teamAId,
        teamBId: basicsForm.teamBId,
        matchOrder: basicsForm.matchOrder,
      })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save match')
      setBusy(false)
    }
  }

  async function handleRoundUpsert() {
    setBusy(true)
    setError(null)
    try {
      await upsertRound(match.id, roundForm)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save round')
      setBusy(false)
    }
  }

  async function handleRoundDelete(roundNumber: number) {
    setBusy(true)
    setError(null)
    try {
      await deleteRound(match.id, roundNumber)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete round')
      setBusy(false)
    }
  }

  async function handleScoreUpsert(teamId: string, points: number) {
    setBusy(true)
    setError(null)
    try {
      await upsertMiniGameScore(match.id, { teamId, points })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save score')
      setBusy(false)
    }
  }

  async function handleScoreDelete(teamId: string) {
    setBusy(true)
    setError(null)
    try {
      await deleteMiniGameScore(match.id, teamId)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete score')
      setBusy(false)
    }
  }

  async function handleWarningSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await insertWarning(match.id, warningForm)
      setAddingWarning(false)
      setWarningForm({ teamId: '', reason: '', note: '' })
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add warning')
      setBusy(false)
    }
  }

  async function handleWarningDelete(warningId: string) {
    setBusy(true)
    setError(null)
    try {
      await deleteWarning(warningId)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete warning')
      setBusy(false)
    }
  }

  async function handleSpecialOutcomeSubmit() {
    if (!specialOutcome) return
    setBusy(true)
    setError(null)
    try {
      await setSpecialOutcome(match.id, specialOutcome)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set special outcome')
      setBusy(false)
    }
  }

  async function handleSpecialOutcomeClear() {
    setBusy(true)
    setError(null)
    try {
      await clearSpecialOutcome(match.id)
      onSaved()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear special outcome')
      setBusy(false)
    }
  }

  const outcomeLabels: Record<'win_a' | 'win_b' | 'draw', string> = {
    win_a: 'Team A wins',
    win_b: 'Team B wins',
    draw: 'Draw',
  }

  const specialOutcomeLabels: Record<'no_show' | 'both_lose' | 'disqualification', string> = {
    no_show: 'No-show',
    both_lose: 'Both lose',
    disqualification: 'Disqualification',
  }

  return (
    <div className="max-w-2xl">
      <Modal
        title="Edit match"
        description="Modify match details, rounds, scores, warnings, and special outcomes."
        onClose={onClose}
      >
        {error && (
          <div className="mb-4 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800" role="alert">
            {error}
          </div>
        )}

        <div className="mb-4 border-b border-cream-200 flex gap-1 overflow-x-auto">
          {(['basics', 'rounds', 'scores', 'warnings', 'special'] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
                activeTab === tab
                  ? 'text-brand-700 border-b-2 border-brand-600'
                  : 'text-ink-500 hover:text-ink-700'
              }`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>

        {/* BASICS TAB */}
        {activeTab === 'basics' && (
          <form onSubmit={handleBasicsSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Dohyo</label>
              <select
                value={basicsForm.arenaId}
                onChange={e => setBasicsForm({ ...basicsForm, arenaId: e.target.value })}
                className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              >
                <option value="">Select dohyo</option>
                {arenas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Status</label>
              <select
                value={basicsForm.status}
                onChange={e => setBasicsForm({ ...basicsForm, status: e.target.value })}
                className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              >
                <option value="scheduled">Scheduled</option>
                <option value="called">Called</option>
                <option value="in_progress">In progress</option>
                <option value="finished">Finished</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Team A</label>
              <select
                value={basicsForm.teamAId}
                onChange={e => setBasicsForm({ ...basicsForm, teamAId: e.target.value })}
                className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                required
              >
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Team B</label>
              <select
                value={basicsForm.teamBId}
                onChange={e => setBasicsForm({ ...basicsForm, teamBId: e.target.value })}
                className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                required
              >
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-ink-700 mb-1">Match order</label>
              <input
                type="number"
                min="1"
                value={basicsForm.matchOrder}
                onChange={e => setBasicsForm({ ...basicsForm, matchOrder: parseInt(e.target.value) || 0 })}
                className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Saving…' : 'Save basics'}
              </Button>
            </div>
          </form>
        )}

        {/* ROUNDS TAB */}
        {activeTab === 'rounds' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-medium text-ink-900">Round outcomes</h4>
              <Button size="sm" onClick={() => {
                setEditingRound(rounds.length + 1)
                setRoundForm({ roundNumber: rounds.length + 1, outcome: 'win_a', isSuddenDeath: false })
              }}>
                Add round
              </Button>
            </div>

            {loadingRounds ? (
              <LoadingState label="Loading rounds…" />
            ) : rounds.length === 0 ? (
              <p className="text-sm text-ink-500 py-8 text-center">No rounds recorded yet.</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {rounds.map(round => (
                  <div key={round.roundNumber} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-cream-200 bg-cream-50">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-ink-700">Round {round.roundNumber}</span>
                      <Badge tone={round.outcome === 'win_a' ? 'gold' : round.outcome === 'win_b' ? 'softRed' : 'neutral'}>
                        {outcomeLabels[round.outcome]}
                      </Badge>
                      {round.isSuddenDeath && <Badge tone="softRed">Sudden death</Badge>}
                      {round.reason && <span className="text-xs text-ink-500">{round.reason}</span>}
                    </div>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" onClick={() => {
                        setEditingRound(round.roundNumber)
                        setRoundForm({ roundNumber: round.roundNumber, outcome: round.outcome, isSuddenDeath: round.isSuddenDeath, reason: round.reason })
                      }}>
                        Edit
                      </Button>
                      <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => handleRoundDelete(round.roundNumber)} disabled={busy}>
                        Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(editingRound !== null) && (
              <div className="rounded-lg border border-gold-500/50 bg-gold-50 p-4">
                <h4 className="font-medium text-ink-900 mb-3">Editing round {editingRound}</h4>
                <div className="space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-ink-700 mb-1">Outcome</label>
                    <select
                      value={roundForm.outcome}
                      onChange={e => setRoundForm({ ...roundForm, outcome: e.target.value as 'win_a' | 'win_b' | 'draw' })}
                      className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                    >
                      <option value="win_a">Team A wins</option>
                      <option value="win_b">Team B wins</option>
                      <option value="draw">Draw</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="sudden-death"
                      checked={roundForm.isSuddenDeath}
                      onChange={e => setRoundForm({ ...roundForm, isSuddenDeath: e.target.checked })}
                      className="rounded border-cream-300 text-brand-600 focus:ring-brand-500"
                    />
                    <label htmlFor="sudden-death" className="text-sm font-medium text-ink-700">Sudden death</label>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-ink-700 mb-1">Reason (optional)</label>
                    <input
                      type="text"
                      value={roundForm.reason ?? ''}
                      onChange={e => setRoundForm({ ...roundForm, reason: e.target.value })}
                      className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setEditingRound(null)}>Cancel</Button>
                    <Button size="sm" onClick={handleRoundUpsert} disabled={busy}>
                      {busy ? 'Saving…' : 'Save round'}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* MINI-GAME SCORES TAB */}
        {activeTab === 'scores' && (
          <div className="space-y-4">
            <h4 className="font-medium text-ink-900">Mini-game scores</h4>

            {loadingScores ? (
              <LoadingState label="Loading scores…" />
            ) : (
              <div className="space-y-2">
                {teams.map(team => {
                  const existing = miniGameScores.find(s => s.teamId === team.id)
                  return (
                    <div key={team.id} className="flex items-center gap-3 p-3 rounded-lg border border-cream-200 bg-cream-50">
                      <span className="font-medium text-ink-900 min-w-[150px]">{team.name}</span>
                      {existing ? (
                        <>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={existing.points}
                            onChange={e => handleScoreUpsert(team.id, parseInt(e.target.value) || 0)}
                            className="w-24 rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm text-center focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                          />
                          <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => handleScoreDelete(team.id)} disabled={busy}>
                            Delete
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" onClick={() => handleScoreUpsert(team.id, 0)} disabled={busy}>
                          Add score
                        </Button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* WARNINGS TAB */}
        {activeTab === 'warnings' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-medium text-ink-900">Warnings</h4>
              <Button size="sm" onClick={() => { setAddingWarning(true); setWarningForm({ teamId: teams[0]?.id ?? '', reason: 'damaged_dohyo', note: '' }) }}>
                Add warning
              </Button>
            </div>

            {loadingWarnings ? (
              <LoadingState label="Loading warnings…" />
            ) : warnings.length === 0 && !addingWarning ? (
              <p className="text-sm text-ink-500 py-8 text-center">No warnings recorded.</p>
            ) : (
              <>
                {warnings.map(warning => (
                  <div key={warning.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-cream-200 bg-cream-50">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <span className="font-medium text-ink-900">{teamMap.get(warning.teamId) ?? warning.teamId}</span>
                      <Badge tone="softRed">{warning.reason.replace('_', ' ')}</Badge>
                      {warning.note && <span className="text-xs text-ink-500">{warning.note}</span>}
                      {warning.roundId && <span className="text-xs font-mono text-ink-400">Round {warning.roundId}</span>}
                    </div>
                    <Button variant="ghost" size="sm" className="text-brand-700" onClick={() => handleWarningDelete(warning.id)} disabled={busy}>
                      Delete
                    </Button>
                  </div>
                ))}

                {addingWarning && (
                  <form onSubmit={handleWarningSubmit} className="rounded-lg border border-gold-500/50 bg-gold-50 p-4 space-y-3">
                    <h4 className="font-medium text-ink-900">Add warning</h4>
                    <div>
                      <label className="block text-sm font-medium text-ink-700 mb-1">Team</label>
                      <select
                        value={warningForm.teamId}
                        onChange={e => setWarningForm({ ...warningForm, teamId: e.target.value })}
                        className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                        required
                      >
                        {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink-700 mb-1">Reason</label>
                      <select
                        value={warningForm.reason}
                        onChange={e => setWarningForm({ ...warningForm, reason: e.target.value })}
                        className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                        required
                      >
                        <option value="damaged_dohyo">Damaged dohyo</option>
                        <option value="preparation_over_one_minute">Preparation over 1 minute</option>
                        <option value="early_start">Early start</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink-700 mb-1">Note (optional)</label>
                      <input
                        type="text"
                        value={warningForm.note ?? ''}
                        onChange={e => setWarningForm({ ...warningForm, note: e.target.value })}
                        className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button type="button" variant="ghost" size="sm" onClick={() => { setAddingWarning(false); setWarningForm({ teamId: '', reason: 'damaged_dohyo', note: '' }) }}>Cancel</Button>
                      <Button type="submit" size="sm" disabled={busy}>
                        {busy ? 'Adding…' : 'Add warning'}
                      </Button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        )}

        {/* SPECIAL OUTCOMES TAB */}
        {activeTab === 'special' && (
          <div className="space-y-4">
            <h4 className="font-medium text-ink-900">Special outcomes</h4>

            {loadingSpecial ? (
              <LoadingState label="Loading…" />
            ) : specialOutcome ? (
              <div className="rounded-lg border border-brand-600/30 bg-brand-50 p-4 space-y-3">
                <div className="flex items-center gap-3">
                  <Badge tone="softRed">{specialOutcomeLabels[specialOutcome.type]}</Badge>
                  {specialOutcome.teamId && (
                    <span className="font-medium text-ink-900">Team: {teamMap.get(specialOutcome.teamId) ?? specialOutcome.teamId}</span>
                  )}
                </div>
                {specialOutcome.type === 'disqualification' && (
                  <div className="grid gap-2 sm:grid-cols-2 text-sm">
                    <div><span className="font-semibold text-ink-700">Points A:</span> {specialOutcome.awardedPointsA ?? '—'}</div>
                    <div><span className="font-semibold text-ink-700">Points B:</span> {specialOutcome.awardedPointsB ?? '—'}</div>
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="secondary" onClick={handleSpecialOutcomeClear} disabled={busy}>
                    {busy ? 'Clearing…' : 'Clear special outcome'}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-ink-600">No special outcome set. Choose one to apply:</p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {(['no_show', 'both_lose', 'disqualification'] as const).map(type => (
                    <Button
                      key={type}
                      variant="secondary"
                      className="h-auto py-3 text-left"
                      onClick={() => setSpecialOutcomeState({ type, teamId: type === 'no_show' || type === 'disqualification' ? teams[0]?.id ?? '' : null })}
                    >
                      <div className="font-medium text-ink-900">{specialOutcomeLabels[type]}</div>
                      <div className="text-xs text-ink-500">
                        {type === 'no_show' ? 'One team did not appear' : type === 'both_lose' ? 'Both teams lose (0-0)' : 'Disqualify a team with custom points'}
                      </div>
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {specialOutcome && !loadingSpecial && (
              <div className="rounded-lg border border-gold-500/50 bg-gold-50 p-4 space-y-3">
                <h4 className="font-medium text-ink-900">Set {specialOutcomeLabels[specialOutcome.type]}</h4>
                {(specialOutcome.type === 'no_show' || specialOutcome.type === 'disqualification') && (
                  <div>
                    <label className="block text-sm font-medium text-ink-700 mb-1">Team</label>
                    <select
                      value={specialOutcome.teamId ?? ''}
                      onChange={e => setSpecialOutcomeState({ ...specialOutcome, teamId: e.target.value as string })}
                      className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                    >
                      <option value="">Select team</option>
                      {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                )}
                {specialOutcome.type === 'disqualification' && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm font-medium text-ink-700 mb-1">Points awarded to Team A</label>
                      <input
                        type="number"
                        min="0"
                        max="3"
                        value={specialOutcome.awardedPointsA ?? 0}
                        onChange={e => setSpecialOutcomeState({ ...specialOutcome, awardedPointsA: parseInt(e.target.value) || null })}
                        className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-ink-700 mb-1">Points awarded to Team B</label>
                      <input
                        type="number"
                        min="0"
                        max="3"
                        value={specialOutcome.awardedPointsB ?? 0}
                        onChange={e => setSpecialOutcomeState({ ...specialOutcome, awardedPointsB: parseInt(e.target.value) || null })}
                        className="w-full rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                      />
                    </div>
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-2">
                  <Button variant="ghost" onClick={() => setSpecialOutcomeState(null)} disabled={busy}>Cancel</Button>
                  <Button onClick={handleSpecialOutcomeSubmit} disabled={busy}>
                    {busy ? 'Applying…' : 'Apply special outcome'}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

      </Modal>
    </div>
  )
}

// --- PHASE CONTROLS WITH CONFIRMATIONS ---

function PhaseControls({
  phases,
  state,
  onRefresh,
}: {
  phases: DashboardPhase[]
  state: DashboardState
  onRefresh: () => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmOpen, setConfirmOpen] = useState<{
    action: 'lockPhase1' | 'previewGroupDraw' | 'lockGroupDraw' | 'createGroupMatches' | 'createKnockout' | 'lockKnockout'
    data?: unknown
  } | null>(null)

  const phaseMap = useMemo(() => new Map(phases.map(p => [p.key, p])), [phases])
  const phase1 = phaseMap.get('phase_1')
  const group = phaseMap.get('group')
  const knockout = phaseMap.get('knockout')
  const phase1State = phase1?.name ?? 'pending'
  const groupState = group?.name ?? 'pending'
  const knockoutState = knockout?.name ?? 'pending'

  async function handleLockPhase1() {
    const standingsJson = state.standings.phase_1
    setConfirmOpen({ action: 'lockPhase1', data: standingsJson })
  }

  async function handlePreviewGroupDraw() {
    setBusy('previewGroupDraw')
    setError(null)
    try {
      const result = await previewGroupDraw()
      setConfirmOpen({ action: 'lockGroupDraw', data: result.groups })
      setNotice(result.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to preview group draw')
    } finally {
      setBusy(null)
    }
  }

  async function handleCreateGroupMatches() {
    setBusy('createGroupMatches')
    setError(null)
    try {
      const result = await createGroupMatches()
      setNotice(result.message)
      onRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group matches')
    } finally {
      setBusy(null)
    }
  }

  async function handleCreateKnockout() {
    setConfirmOpen({ action: 'createKnockout' })
  }

  async function handleLockKnockout() {
    setConfirmOpen({ action: 'lockKnockout' })
  }

  function setNotice(msg: string) {
    // We'll use a callback to the parent to show notices
    console.log('Notice:', msg)
  }

  // Execute confirmed actions
  useEffect(() => {
    if (!confirmOpen) return
    let mounted = true

    async function execute() {
      if (!confirmOpen) return
      setBusy(confirmOpen.action)
      setError(null)
      try {
        switch (confirmOpen.action) {
          case 'lockPhase1': {
            const result = await lockPhase1(confirmOpen.data)
            if (mounted) setNotice(result.message)
            break
          }
          case 'lockGroupDraw': {
            const result = await lockGroupDraw(confirmOpen.data)
            if (mounted) setNotice(result.message)
            break
          }
          case 'createKnockout': {
            const result = await createKnockoutBracket()
            if (mounted) setNotice(result.message)
            break
          }
          case 'lockKnockout': {
            const result = await lockKnockoutBracket()
            if (mounted) setNotice(result.message)
            break
          }
        }
        if (mounted) onRefresh()
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : 'Action failed')
      } finally {
        if (mounted) {
          setBusy(null)
          setConfirmOpen(null)
        }
      }
    }

    execute()
    return () => { mounted = false }
  }, [confirmOpen, onRefresh])

  return (
    <Card title="Phase controls" description="Manage competition phase transitions. All changes are audited.">
      {error && (
        <div className="mb-4 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800" role="alert">
          {error}
        </div>
      )}

      <div className="space-y-4">
        <div className="p-4 rounded-lg border border-cream-300 bg-cream-50">
          <h4 className="font-semibold text-ink-900 mb-2">Current phase states</h4>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-ink-500">Phase 1</dt>
            <dd className="font-medium capitalize">{phase1State}</dd>
            <dt className="text-ink-500">Groups</dt>
            <dd className="font-medium capitalize">{groupState}</dd>
            <dt className="text-ink-500">Knockout</dt>
            <dd className="font-medium capitalize">{knockoutState}</dd>
          </dl>
        </div>

        <div className="space-y-3">
          {/* Phase 1 → Groups */}
          {phase1State === 'completed' && groupState === 'pending' && (
            <div className="p-4 rounded-lg border border-cream-200 bg-cream-50 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h5 className="font-medium text-ink-900">Start Group Phase</h5>
                  <p className="text-sm text-ink-600">Lock Phase 1 standings and run the group draw preview.</p>
                </div>
                <Button variant="primary" onClick={handleLockPhase1} disabled={busy !== null}>
                  {busy === 'lockPhase1' ? 'Locking…' : 'Lock Phase 1 & Preview Draw'}
                </Button>
              </div>
            </div>
          )}

          {/* Groups pending - show draw preview option */}
          {groupState === 'pending' && phase1State === 'completed' && (
            <div className="p-4 rounded-lg border border-cream-200 bg-cream-50 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h5 className="font-medium text-ink-900">Preview Group Draw</h5>
                  <p className="text-sm text-ink-600">View the proposed groups before locking them.</p>
                </div>
                <Button variant="secondary" onClick={handlePreviewGroupDraw} disabled={busy !== null}>
                  {busy === 'previewGroupDraw' ? 'Previewing…' : 'Preview Group Draw'}
                </Button>
              </div>
            </div>
          )}

          {/* Groups drawn but not locked */}
          {groupState === 'drawn' && (
            <div className="p-4 rounded-lg border border-cream-200 bg-cream-50 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h5 className="font-medium text-ink-900">Lock Group Draw</h5>
                  <p className="text-sm text-ink-600">Confirm the group assignments and create group matches.</p>
                </div>
                <Button variant="primary" onClick={handleCreateGroupMatches} disabled={busy !== null}>
                  {busy === 'createGroupMatches' ? 'Creating…' : 'Lock Groups & Create Matches'}
                </Button>
              </div>
            </div>
          )}

          {/* Groups locked, knockout pending */}
          {groupState === 'completed' && knockoutState === 'pending' && (
            <div className="p-4 rounded-lg border border-cream-200 bg-cream-50 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h5 className="font-medium text-ink-900">Start Knockout Phase</h5>
                  <p className="text-sm text-ink-600">Create the knockout bracket with 8 quarter-final slots.</p>
                </div>
                <Button variant="primary" onClick={handleCreateKnockout} disabled={busy !== null}>
                  {busy === 'createKnockout' ? 'Creating…' : 'Create Knockout Bracket'}
                </Button>
              </div>
            </div>
          )}

          {/* Knockout bracket exists but not locked */}
          {knockoutState === 'drawn' && (
            <div className="p-4 rounded-lg border border-cream-200 bg-cream-50 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h5 className="font-medium text-ink-900">Lock Knockout Bracket</h5>
                  <p className="text-sm text-ink-600">Finalize the 8 quarter-finalists and create quarter-final matches.</p>
                </div>
                <Button variant="primary" onClick={handleLockKnockout} disabled={busy !== null}>
                  {busy === 'lockKnockout' ? 'Locking…' : 'Lock Knockout Bracket'}
                </Button>
              </div>
            </div>
          )}

          {/* Finalize competition */}
          {knockoutState === 'completed' && (
            <div className="p-4 rounded-lg border border-cream-200 bg-cream-50 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h5 className="font-medium text-ink-900">Competition Complete</h5>
                  <p className="text-sm text-ink-600">All phases finished. Champion determined.</p>
                </div>
                <Button variant="secondary" disabled>Finalized</Button>
              </div>
            </div>
          )}

          <Button variant="ghost" onClick={onRefresh} disabled={busy !== null}>
            {busy ? 'Working…' : 'Refresh'}
          </Button>
        </div>
      </div>

      {/* Confirmation dialogs */}
      {confirmOpen && (
        <ConfirmDialog
          title={
            confirmOpen.action === 'lockPhase1' ? 'Lock Phase 1?' :
            confirmOpen.action === 'lockGroupDraw' ? 'Lock Group Draw?' :
            confirmOpen.action === 'createKnockout' ? 'Create Knockout Bracket?' :
            confirmOpen.action === 'lockKnockout' ? 'Lock Knockout Bracket?' :
            'Confirm Action?'
          }
          description={
            <>
              {confirmOpen.action === 'lockPhase1' && (
                <p className="text-sm leading-relaxed text-ink-700">
                  This will finalize Phase 1 standings and show a preview of the group draw.
                  Phase 1 matches can no longer be modified after this.
                </p>
              )}
              {confirmOpen.action === 'lockGroupDraw' && (
                <p className="text-sm leading-relaxed text-ink-700">
                  This will lock the group assignments and create all group phase matches.
                  The group draw cannot be changed after this.
                </p>
              )}
              {confirmOpen.action === 'createKnockout' && (
                <p className="text-sm leading-relaxed text-ink-700">
                  This creates the knockout bracket with 8 empty quarter-final slots.
                  You will place teams manually in the next step.
                </p>
              )}
              {confirmOpen.action === 'lockKnockout' && (
                <p className="text-sm leading-relaxed text-ink-700">
                  This finalizes the 8 quarter-finalists and creates the quarter-final matches.
                  The bracket can never change after this.
                </p>
              )}
              <p className="mt-2 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
                This action is audited and cannot be undone.
              </p>
            </>
          }
          onConfirm={() => {}}
          onCancel={() => setConfirmOpen(null)}
          confirmLabel={
            confirmOpen.action === 'lockPhase1' ? 'Lock Phase 1' :
            confirmOpen.action === 'lockGroupDraw' ? 'Lock Groups' :
            confirmOpen.action === 'createKnockout' ? 'Create Bracket' :
            'Lock Bracket'
          }
          danger={confirmOpen.action === 'lockKnockout' || confirmOpen.action === 'lockPhase1'}
          busy={busy !== null}
        />
      )}
    </Card>
  )
}

// --- MAIN COMPONENT ---

export function DashboardPage() {
  const [state, setState] = useState<DashboardState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [matchesFilter, setMatchesFilter] = useState<MatchesFilter>({ status: 'all', arenaId: 'all', phaseKey: 'all', search: '' })
  const [notice, setNotice] = useState<string | null>(null)
  const [editMatch, setEditMatch] = useState<DashboardMatch | null>(null)
  const [playoffTeams, setPlayoffTeams] = useState<{ teamAId: string; teamBId: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchDashboardState()
      setState(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error during load')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const dohyoViews = useMemo(() =>
    state ? buildDohyoLiveView(state.arenas, state.matches) : [],
    [state],
  )

  function handleMatchSaved() {
    setEditMatch(null)
    void load()
  }

  function handleCreatePlayoff(teamAId: string, teamBId: string) {
    setPlayoffTeams({ teamAId, teamBId })
  }

  async function handlePlayoffConfirm() {
    if (!playoffTeams || !state) return
    setError(null)
    try {
      const phaseId = await getPhaseId('group')
      if (!phaseId) throw new Error('Group phase not found')
      await createPlayoffMatch(phaseId, playoffTeams.teamAId, playoffTeams.teamBId, 'Playoff')
      setPlayoffTeams(null)
      setNotice('Playoff match created.')
      void load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create playoff match')
    }
  }

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Live overview of all dohyos, matches, standings, and phase controls."
      />

      {loading && (
        <LoadingState label="Loading dashboard..." className="py-12" />
      )}

      {error && (
        <ErrorState title="Dashboard could not load" message={error} onRetry={() => void load()} />
      )}

      {!state && !loading && !error && null}

      {!loading && !error && state && (
        <>
          {notice && (
            <p role="status" className="mb-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800">
              {notice}
            </p>
          )}

          <Tabs defaultValue="dohyos" className="space-y-6">
            <TabList className="flex flex-wrap gap-1">
              <TabTrigger value="dohyos">Dohyos (Live)</TabTrigger>
              <TabTrigger value="matches">All Matches</TabTrigger>
              <TabTrigger value="teams">Teams</TabTrigger>
              <TabTrigger value="standings">Standings</TabTrigger>
              <TabTrigger value="ties">Unresolved Ties</TabTrigger>
              <TabTrigger value="audit">Audit Log</TabTrigger>
              <TabTrigger value="phases">Phase Controls</TabTrigger>
            </TabList>

            <TabContent value="dohyos" className="space-y-6">
              <DohyoLiveViewCard dohyoViews={dohyoViews} />
            </TabContent>

            <TabContent value="matches" className="space-y-4">
              <MatchesTable
                matches={state.matches}
                teams={state.teams}
                arenas={state.arenas}
                filter={matchesFilter}
                onFilterChange={setMatchesFilter}
                onEditMatch={setEditMatch}
              />
            </TabContent>

            <TabContent value="teams" className="space-y-4">
              <TeamsTable teams={state.teams} />
            </TabContent>

            <TabContent value="standings" className="space-y-6">
              <StandingsTable
                standings={state.standings.phase_1.standings}
                title="Phase 1 standings"
              />
              <StandingsTable
                standings={state.standings.group.standings}
                title="Group phase standings"
              />
              <StandingsTable
                standings={state.standings.knockout.standings}
                title="Knockout standings"
              />
            </TabContent>

            <TabContent value="ties" className="space-y-4">
              <UnresolvedTiesList
                ties={state.unresolvedTies}
                teams={state.teams}
                onCreatePlayoff={handleCreatePlayoff}
              />
            </TabContent>

            <TabContent value="audit" className="space-y-4">
              <AuditLogList entries={state.auditLog} />
            </TabContent>

            <TabContent value="phases" className="space-y-4">
              <PhaseControls phases={state.phases} state={state} onRefresh={load} />
            </TabContent>
          </Tabs>

          {editMatch && (
            <MatchEditDialog
              match={editMatch}
              teams={state.teams}
              arenas={state.arenas}
              onClose={() => setEditMatch(null)}
              onSaved={handleMatchSaved}
            />
          )}

          {playoffTeams && (
            <ConfirmDialog
              title="Create playoff match?"
              description={
                <>
                  <p className="text-sm leading-relaxed text-ink-700">
                    Create a playoff match between <strong>{playoffTeams.teamAId}</strong> and <strong>{playoffTeams.teamBId}</strong> to resolve the tie.
                  </p>
                  <p className="mt-2 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
                    This action is audited.
                  </p>
                </>
              }
              onConfirm={handlePlayoffConfirm}
              onCancel={() => setPlayoffTeams(null)}
              confirmLabel="Create playoff"
              busy={false}
            />
          )}
        </>
      )}
    </>
  )
}

export { DashboardPage as AdminDashboardPage }