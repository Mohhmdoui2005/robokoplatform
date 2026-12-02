/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useMemo, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { LoadingState } from '../../components/ui/LoadingState'
import { ErrorState } from '../../components/ui/ErrorState'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { WarningIcon } from '../../components/ui/icons'
import {
  fetchMyTeamInfo,
  fetchMyPhase1Standing,
  fetchMyGroupInfo,
  fetchKnockoutBracket,
  type MyPhase1Standing,
  type MyGroupInfo,
} from '../../data/participant'
import {
  type ResolvedKnockoutMatch,
  type KnockoutMatchId,
} from '../../lib/knockout'
import { useRealtime } from '../../hooks/useRealtime'
import { ConnectionStatus } from '../../components/ui/ConnectionStatus'

function levelBadge(level: number | null) {
  if (!level) return <Badge tone="neutral">—</Badge>
  if (level === 1) return <Badge tone="gold">Shogun (L1)</Badge>
  if (level === 2) return <Badge tone="softRed">Samurai (L2)</Badge>
  return <Badge tone="ink">Ashigaru (L3)</Badge>
}

function TiebreakerRow({
  label,
  value,
}: {
  label: string
  value: string | number
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
      <span className="font-medium text-ink-700">{label}</span>
      <span className="font-mono font-semibold text-ink-900">{value}</span>
    </div>
  )
}

export function StandingsPage() {
  const [teamInfo, setTeamInfo] = useState<Awaited<
    ReturnType<typeof fetchMyTeamInfo>
  > | null>(null)
  const [phase1Standing, setPhase1Standing] = useState<MyPhase1Standing | null>(
    null,
  )
  const [groupInfo, setGroupInfo] = useState<MyGroupInfo | null>(null)
  const [knockoutBracket, setKnockoutBracket] = useState<Awaited<
    ReturnType<typeof fetchKnockoutBracket>
  > | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [info, p1, group, ko] = await Promise.all([
        fetchMyTeamInfo(),
        fetchMyPhase1Standing(),
        fetchMyGroupInfo(),
        fetchKnockoutBracket(),
      ])
      setTeamInfo(info)
      setPhase1Standing(p1)
      setGroupInfo(group)
      setKnockoutBracket(ko)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load standings')
    } finally {
      setLoading(false)
    }
  }, [])

  // Stable tables list
  const tables = useMemo(
    () => [
      { table: 'matches' },
      { table: 'match_rounds' },
      { table: 'mini_game_scores' },
      { table: 'warnings' },
      { table: 'knockout_slots' },
      { table: 'knockout_brackets' },
      { table: 'group_members' },
    ],
    [],
  )

  // Realtime - only one channel, stable deps
  const { status, pollCount } = useRealtime({
    channelName: 'participant-standings',
    tables,
    onChange: loadData,
    pollingInterval: 15000,
    debug: false,
  })

  if (loading) {
    return (
      <>
        <PageHeader
          title="Standings"
          description="Your position across all phases."
        />
        <LoadingState label="Loading standings…" className="py-12" />
      </>
    )
  }

  if (error) {
    return (
      <>
        <PageHeader
          title="Standings"
          description="Your position across all phases."
        />
        <ErrorState
          title="Standings not loaded"
          message={error}
          onRetry={() => window.location.reload()}
          className="mt-4"
        />
      </>
    )
  }

  if (!teamInfo) {
    return (
      <>
        <PageHeader
          title="Standings"
          description="Your position across all phases."
        />
        <Card className="mt-4">
          <p className="text-sm leading-relaxed text-ink-600">
            Could not determine your team. Please sign in again.
          </p>
        </Card>
      </>
    )
  }

  const hasAnyData = phase1Standing || groupInfo || knockoutBracket

  return (
    <>
      <PageHeader
        title="Standings"
        description="Your position across all phases."
        subtitle={
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="font-semibold text-ink-900">{teamInfo.name}</span>
            {teamInfo.level !== null && levelBadge(teamInfo.level)}
            <Badge tone="neutral">{teamInfo.status}</Badge>
          </div>
        }
        actions={<ConnectionStatus status={status} pollCount={pollCount} />}
      />

      {/* Phase 1 Standing */}
      {phase1Standing && (
        <section className="mb-6">
          <h3 className="mb-3 text-sm font-semibold text-ink-600">Phase 1</h3>
          <Card>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Rank"
                value={phase1Standing.rank ?? '—'}
                highlight={
                  phase1Standing.rank !== null && phase1Standing.rank <= 15
                }
              />
              <StatCard label="Points" value={phase1Standing.points} />
              <StatCard
                label="Mini-game pts"
                value={phase1Standing.miniGamePoints}
              />
              <StatCard label="Warnings" value={phase1Standing.warnings} />
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatCard
                label="Matches played"
                value={phase1Standing.matchesPlayed}
              />
              <StatCard
                label="Qualifies"
                value={phase1Standing.qualifies ? 'Yes' : 'No'}
                highlight={phase1Standing.qualifies}
              />
              <StatCard label="Cutoff" value={`Top ${phase1Standing.cutoff}`} />
              <StatCard label="Total teams" value={phase1Standing.totalTeams} />
            </div>

            {/* Tiebreaker breakdown */}
            <div className="mt-4 rounded-lg border border-cream-300 bg-cream-50 p-3">
              <h4 className="mb-2 text-sm font-semibold text-ink-600">
                Tiebreakers (in order)
              </h4>
              <div className="space-y-1 text-xs">
                <TiebreakerRow
                  label="1. Competition points"
                  value={phase1Standing.points}
                />
                <TiebreakerRow
                  label="2. Mini-game points"
                  value={phase1Standing.miniGamePoints}
                />
                <TiebreakerRow
                  label="3. Fewer warnings"
                  value={phase1Standing.warnings}
                />
                {phase1Standing.unresolvedTie && (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-brand-700">
                    <WarningIcon className="h-3.5 w-3.5 shrink-0" />
                    Unresolved tie — playoff needed to determine exact rank
                  </p>
                )}
              </div>
            </div>

            {phase1Standing.unresolvedTie && (
              <p className="mt-3 text-xs text-brand-700">
                Your rank is tied with another team. A playoff match will decide
                the final order.
              </p>
            )}
          </Card>
        </section>
      )}

      {/* Group Phase */}
      {groupInfo && (
        <section className="mb-6">
          <h3 className="mb-3 text-sm font-semibold text-ink-600">
            Group Phase{' '}
            {groupInfo.groupLabel ? `· Group ${groupInfo.groupLabel}` : ''}
          </h3>
          <Card>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <caption className="sr-only">
                  Group {groupInfo.groupLabel} table, with your team highlighted
                </caption>
                <thead className="bg-cream-100 text-xs text-ink-600">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">#</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Team</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Level</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Pts</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Mini-game</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Warn</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Played</th>
                    <th scope="col" className="px-3 py-2 font-semibold">Qual.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {groupInfo.table.map((row) => (
                    <tr
                      key={row.teamId}
                      className={row.isMe ? 'bg-brand-50' : undefined}
                    >
                      <td className="px-3 py-2 font-mono font-semibold text-ink-700">
                        {row.rank ?? '—'}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={
                            row.isMe
                              ? 'font-semibold text-ink-900'
                              : 'text-ink-700'
                          }
                        >
                          {row.teamName}{' '}
                          {row.isMe && (
                            <span className="ml-1 text-xs text-brand-600">
                              (You)
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-center">
                        {levelBadge(row.level)}
                      </td>
                      <td className="px-3 py-2 font-mono font-semibold text-ink-900">
                        {row.points}
                      </td>
                      <td className="px-3 py-2 font-mono font-medium text-brand-700">
                        {row.miniGamePoints >= 0 ? '+' : ''}
                        {row.miniGamePoints}
                      </td>
                      <td className="px-3 py-2 text-center font-mono text-brand-700">
                        {row.warnings}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {row.matchesPlayed}
                      </td>
                      <td className="px-3 py-2 text-center">
                        {row.qualifies ? (
                          <Badge tone="softRed">Yes</Badge>
                        ) : row.rank !== null && row.rank <= 15 ? (
                          <Badge tone="gold">Maybe</Badge>
                        ) : (
                          <Badge tone="neutral">No</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {groupInfo.table.some((r) => r.unresolvedTie) && (
              <p className="mt-3 flex items-center gap-1.5 text-xs text-brand-700">
                <WarningIcon className="h-3.5 w-3.5 shrink-0" />
                Unresolved tie in this group. A playoff match will decide the
                final order.
              </p>
            )}

            {/* Qualification status for this team */}
            {(() => {
              const myRow = groupInfo.table.find((r) => r.isMe)
              if (!myRow) return null
              return (
                <div className="mt-4 rounded-lg border border-cream-300 bg-cream-50 p-3">
                  <h4 className="mb-2 text-sm font-semibold text-ink-600">
                    Your qualification
                  </h4>
                  <div className="space-y-1 text-sm">
                    <p>
                      <span className="font-medium">Rank in group:</span> #
                      {myRow.rank ?? '—'}
                    </p>
                    <p>
                      <span className="font-medium">Status:</span>{' '}
                      {myRow.rank === 1 ? (
                        <span className="font-semibold text-brand-700">
                          Group winner — advances to knockout
                        </span>
                      ) : myRow.rank === 2 ? (
                        <span className="font-semibold text-brand-700">
                          Runner-up — competes for best 3 runners-up spots
                        </span>
                      ) : (
                        <span className="font-semibold text-ink-600">
                          Does not advance from group phase
                        </span>
                      )}
                    </p>
                  </div>
                </div>
              )
            })()}
          </Card>
        </section>
      )}

      {/* Knockout Bracket */}
      {knockoutBracket && (
        <section className="mb-6">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-600">
            Knockout Bracket
            {knockoutBracket.locked && <Badge tone="gold">Locked</Badge>}
          </h3>
          <Card>
            {knockoutBracket.championTeamId && (
              <div className="mb-4 rounded-lg border border-gold-400 bg-gold-50 p-3 text-center">
                <p className="text-sm font-semibold text-ink-800">
                  Champion:{' '}
                  <span className="text-brand-700">
                    {knockoutBracket.championTeamId}
                  </span>
                </p>
              </div>
            )}

            <div className="space-y-6">
              {/* Quarter-finals */}
              <BracketRound
                title="Quarter-finals"
                matches={['QF1', 'QF2', 'QF3', 'QF4']
                  .map((id) => knockoutBracket.matches[id as KnockoutMatchId])
                  .filter((m): m is ResolvedKnockoutMatch => m !== undefined)}
              />

              {/* Semi-finals */}
              <BracketRound
                title="Semi-finals"
                matches={['SF1', 'SF2']
                  .map((id) => knockoutBracket.matches[id as KnockoutMatchId])
                  .filter((m): m is ResolvedKnockoutMatch => m !== undefined)}
              />

              {/* Final */}
              <BracketRound
                title="Final"
                matches={['F']
                  .map((id) => knockoutBracket.matches[id as KnockoutMatchId])
                  .filter((m): m is ResolvedKnockoutMatch => m !== undefined)}
              />
            </div>

            {!knockoutBracket.locked && (
              <p className="mt-4 text-xs text-ink-500">
                The bracket is not locked yet. Quarter-final pairings may still
                change.
              </p>
            )}
          </Card>
        </section>
      )}

      {!hasAnyData && (
        <Card className="mt-4">
          <p className="text-sm leading-relaxed text-ink-600">
            No standings data yet. Phase 1 matches will appear once they are
            created and have results.
          </p>
        </Card>
      )}
    </>
  )
}

function StatCard({
  label,
  value,
  highlight,
}: {
  label: string
  value: string | number
  highlight?: boolean
}) {
  return (
    <div
      className={`rounded-lg border p-3 ${highlight ? 'border-gold-400 bg-gold-50' : 'border-cream-300 bg-cream-50'}`}
    >
      <p className="text-xs font-semibold text-ink-600">{label}</p>
      <p
        className={`mt-1 font-mono text-2xl font-bold tabular-nums ${highlight ? 'text-brand-800' : 'text-ink-900'}`}
      >
        {value}
      </p>
    </div>
  )
}

function BracketRound({
  title,
  matches,
}: {
  title: string
  matches: ResolvedKnockoutMatch[]
}) {
  if (matches.length === 0) return null

  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-ink-600">{title}</h4>
      <div className="space-y-2">
        {matches.map((match) => (
          <KnockoutMatchCard key={match.id} match={match} />
        ))}
      </div>
    </div>
  )
}

function KnockoutMatchCard({ match }: { match: ResolvedKnockoutMatch }) {
  const isFinished = match.status === 'finished'
  const winner = match.result?.winnerTeamId

  const formatTeam = (id: string | null, isWinner: boolean) =>
    id ? (
      <span
        className={`font-mono ${isWinner ? 'font-bold text-brand-700' : 'text-ink-700'}`}
      >
        {id.slice(0, 8)}…
        {isWinner && (
          <>
            <span className="sr-only"> (winner)</span>
            <span
              aria-hidden="true"
              className="ml-2 inline-block h-2 w-2 rotate-45 bg-gold-500 align-middle"
            />
          </>
        )}
      </span>
    ) : (
      <span className="text-ink-400">—</span>
    )

  return (
    <div className="rounded-lg border border-cream-300 bg-cream-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs font-semibold text-ink-600">
            {match.id} ({match.format}R)
          </span>
          <StatusBadge status={match.status} size="sm" />
        </div>
        {isFinished && winner && <Badge tone="softRed" size="sm">Finished</Badge>}
      </div>

      <div className="mt-2 flex items-center justify-between gap-4 text-sm">
        <div className="min-w-0 flex-1 pr-4 text-right">
          {formatTeam(match.teamAId, winner === match.teamAId)}
        </div>
        <div className="flex min-w-[60px] flex-col items-center gap-1 text-center">
          {match.result && (
            <>
              <span className="font-mono text-xs font-semibold text-ink-600">
                {match.result.roundsA} – {match.result.roundsB}
              </span>
              {match.result.requiresMiniGame && (
                <span className="font-mono text-xs font-medium text-brand-700">
                  MG: {match.result.miniGamePointsA}–
                  {match.result.miniGamePointsB}
                </span>
              )}
              {match.result.requiresSuddenDeath && (
                <Badge tone="softRed" size="sm">
                  Sudden death
                </Badge>
              )}
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 pl-4">
          {formatTeam(match.teamBId, winner === match.teamBId)}
        </div>
      </div>

      {match.waitingOn.length > 0 && (
        <p className="mt-2 text-xs text-ink-500">
          Waiting for: {match.waitingOn.join(', ')}
        </p>
      )}
    </div>
  )
}
