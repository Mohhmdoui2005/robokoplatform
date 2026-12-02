import { useCallback, useMemo, useState } from 'react'
import { Badge, type BadgeTone } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { ErrorState } from '../ui/ErrorState'
import { LoadingState } from '../ui/LoadingState'
import { useRealtime } from '../../hooks/useRealtime'
import {
  fetchTeamOptions,
  updateTeamStatus,
  type OrganizerTeamStatus,
  type TeamOption,
} from '../../data/teams'
import type { TeamStatus } from '../../types'

type Mode = 'check-in' | 'inspection'

const statusLabel: Record<TeamStatus, string> = {
  registered: 'Registered',
  present: 'Checked in',
  inspected: 'Inspected',
  failed_inspection: 'Inspection failed',
  absent: 'Absent',
  withdrawn: 'Withdrawn',
  disqualified: 'Disqualified',
}

const statusTone: Record<TeamStatus, BadgeTone> = {
  registered: 'neutral',
  present: 'gold',
  inspected: 'gold',
  failed_inspection: 'red',
  absent: 'ink',
  withdrawn: 'ink',
  disqualified: 'red',
}

const INACTIVE: TeamStatus[] = ['withdrawn', 'disqualified']

export function TeamStatusBoard({ mode }: { mode: Mode }) {
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setTeams(await fetchTeamOptions())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load teams')
    } finally {
      setLoading(false)
    }
  }, [])

  const tables = useMemo(() => [{ table: 'teams' }], [])

  useRealtime({
    channelName: `organizer-${mode}`,
    tables,
    onChange: loadData,
    pollingInterval: 15000,
    debug: false,
  })

  async function applyStatus(team: TeamOption, status: OrganizerTeamStatus) {
    setSavingId(team.id)
    setError(null)
    try {
      await updateTeamStatus(team.id, status)
      setTeams((current) =>
        current.map((row) =>
          row.id === team.id ? { ...row, status } : row,
        ),
      )
      setNotice(`${team.name}: ${statusLabel[status]}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status')
    } finally {
      setSavingId(null)
    }
  }

  const active = teams.filter((team) => !INACTIVE.includes(team.status))
  const done =
    mode === 'check-in'
      ? active.filter((team) => team.status !== 'registered' && team.status !== 'absent')
      : active.filter(
          (team) => team.status === 'inspected' || team.status === 'failed_inspection',
        )

  if (loading) {
    return <LoadingState label="Loading teams…" className="py-12" />
  }

  if (error && teams.length === 0) {
    return (
      <ErrorState
        title="Teams not loaded"
        message={error}
        onRetry={() => void loadData()}
        className="mt-4"
      />
    )
  }

  return (
    <>
      {notice && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800"
        >
          {notice}
        </p>
      )}

      <Card
        title={
          mode === 'check-in' ? 'Arrival desk' : 'Inspection queue'
        }
        description={
          mode === 'check-in'
            ? 'Mark each team present as they arrive.'
            : 'Record the technical inspection for checked-in teams.'
        }
        footer={
          <span className="text-sm text-ink-600">
            {done.length} of {active.length}{' '}
            {mode === 'check-in' ? 'checked in' : 'inspected'} ·{' '}
            {active.length - done.length} remaining
          </span>
        }
      >
        {error && (
          <p className="mb-3 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
            {error}
          </p>
        )}

        {active.length === 0 ? (
          <p className="py-8 text-center text-sm text-ink-600">
            No teams are registered yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <caption className="sr-only">
                {mode === 'check-in'
                  ? 'Team check-in status with arrival actions'
                  : 'Team technical inspection status with pass and fail actions'}
              </caption>
              <thead className="bg-cream-100 text-xs text-ink-600">
                <tr>
                  <th scope="col" className="px-3 py-3 font-semibold">Team</th>
                  <th scope="col" className="px-3 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cream-200">
                {active.map((team) => {
                  const busy = savingId === team.id
                  const checkedIn =
                    team.status === 'present' ||
                    team.status === 'inspected' ||
                    team.status === 'failed_inspection'
                  const awaitingCheckIn = mode === 'inspection' && !checkedIn

                  return (
                    <tr key={team.id}>
                      <td className="px-3 py-3 font-semibold text-ink-900">
                        {team.name}
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={statusTone[team.status]} size="sm">
                          {statusLabel[team.status]}
                        </Badge>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap justify-end gap-2">
                          {mode === 'check-in' ? (
                            <>
                              <Button
                                size="sm"
                                variant={
                                  team.status === 'present' ? 'ghost' : 'secondary'
                                }
                                disabled={busy || team.status === 'present'}
                                onClick={() => void applyStatus(team, 'present')}
                              >
                                Check in
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy || team.status === 'absent'}
                                onClick={() => void applyStatus(team, 'absent')}
                              >
                                Absent
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant={
                                  team.status === 'inspected'
                                    ? 'ghost'
                                    : 'secondary'
                                }
                                disabled={
                                  busy ||
                                  awaitingCheckIn ||
                                  team.status === 'inspected'
                                }
                                onClick={() => void applyStatus(team, 'inspected')}
                              >
                                Pass
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={
                                  busy ||
                                  awaitingCheckIn ||
                                  team.status === 'failed_inspection'
                                }
                                onClick={() =>
                                  void applyStatus(team, 'failed_inspection')
                                }
                              >
                                Fail
                              </Button>
                            </>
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
      </Card>
    </>
  )
}
