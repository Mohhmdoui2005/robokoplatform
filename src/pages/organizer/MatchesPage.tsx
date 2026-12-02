/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useMemo, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { ConnectionStatus } from '../../components/ui/ConnectionStatus'
import { useRealtime } from '../../hooks/useRealtime'
import { fetchDashboardState, type DashboardState } from '../../data/dashboard'
import type { MatchStatus } from '../../types'

const STATUS_OPTIONS = ['all', 'scheduled', 'called', 'in_progress', 'finished']

export function OrganizerMatchesPage() {
  const [state, setState] = useState<DashboardState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [filterSearch, setFilterSearch] = useState('')

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setState(await fetchDashboardState())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load matches')
    } finally {
      setLoading(false)
    }
  }, [])

  const tables = useMemo(() => [{ table: 'matches' }], [])

  const { status, pollCount } = useRealtime({
    channelName: 'organizer-matches',
    tables,
    onChange: loadData,
    pollingInterval: 15000,
    debug: false,
  })

  const teamNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const team of state?.teams ?? []) map.set(team.id, team.name)
    return map
  }, [state])

  const arenaNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const arena of state?.arenas ?? []) map.set(arena.id, arena.name)
    return map
  }, [state])

  const matches = useMemo(() => {
    if (!state) return []
    const term = filterSearch.trim().toLowerCase()
    return state.matches
      .filter((match) => filterStatus === 'all' || match.status === filterStatus)
      .filter((match) => {
        if (!term) return true
        const teamA = teamNames.get(match.teamAId)?.toLowerCase() ?? ''
        const teamB = teamNames.get(match.teamBId)?.toLowerCase() ?? ''
        const arena = match.arenaId
          ? (arenaNames.get(match.arenaId)?.toLowerCase() ?? '')
          : ''
        return (
          teamA.includes(term) ||
          teamB.includes(term) ||
          arena.includes(term) ||
          match.stage.toLowerCase().includes(term)
        )
      })
      .sort((a, b) => {
        if (a.matchOrder !== b.matchOrder) return a.matchOrder - b.matchOrder
        return a.stage.localeCompare(b.stage)
      })
  }, [state, filterStatus, filterSearch, teamNames, arenaNames])

  if (loading) {
    return (
      <>
        <PageHeader
          title="Matches"
          description="Call matches to the dohyo and keep the schedule moving."
        />
        <LoadingState label="Loading matches…" className="py-12" />
      </>
    )
  }

  if (error) {
    return (
      <>
        <PageHeader
          title="Matches"
          description="Call matches to the dohyo and keep the schedule moving."
        />
        <ErrorState
          title="Matches not loaded"
          message={error}
          onRetry={() => void loadData()}
          className="mt-4"
        />
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Matches"
        description="Call matches to the dohyo and keep the schedule moving."
        actions={<ConnectionStatus status={status} pollCount={pollCount} />}
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="flex flex-col gap-1 text-sm font-semibold text-ink-700">
          Status
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-600"
          >
            {STATUS_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option === 'all'
                  ? 'All statuses'
                  : option.replace('_', ' ')}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-1 flex-col gap-1 text-sm font-semibold text-ink-700">
          Search
          <input
            type="search"
            placeholder="Team, arena, or stage"
            value={filterSearch}
            onChange={(e) => setFilterSearch(e.target.value)}
            className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-600"
          />
        </label>
      </div>

      <Card
        title="Floor schedule"
        description="All matches, ordered by slot."
        footer={
          <span className="text-xs text-ink-500">
            {matches.length} of {state?.matches.length ?? 0} matches
          </span>
        }
      >
        {matches.length === 0 ? (
          <p className="py-10 text-center text-sm text-ink-600">
            No matches found. Ask the admin to create matches.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <caption className="sr-only">
                Floor schedule across all arenas, filterable by status and team
              </caption>
              <thead className="bg-cream-100 text-xs text-ink-600">
                <tr>
                  <th scope="col" className="px-3 py-3 font-semibold">Slot</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Arena</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Stage</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Teams</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {matches.map((match) => (
                  <tr key={match.id} className="hover:bg-cream-100/60">
                    <td className="px-3 py-3 font-mono tabular-nums text-ink-600">
                      {match.matchOrder}
                    </td>
                    <td className="px-3 py-3 text-ink-700">
                      {match.arenaId
                        ? (arenaNames.get(match.arenaId) ?? 'Unassigned')
                        : 'Unassigned'}
                    </td>
                    <td className="px-3 py-3 text-ink-700">
                      {match.stage}
                      {match.groupLabel && (
                        <Badge tone="neutral" className="ml-2">
                          Group {match.groupLabel}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 font-semibold text-ink-900">
                      {teamNames.get(match.teamAId) ?? 'Team A'} vs{' '}
                      {teamNames.get(match.teamBId) ?? 'Team B'}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge status={match.status as MatchStatus} size="sm" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
