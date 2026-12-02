/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useMemo, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { LoadingState } from '../../components/ui/LoadingState'
import { ErrorState } from '../../components/ui/ErrorState'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { WarningIcon } from '../../components/ui/icons'
import { fetchMyMatches, fetchNextMatchBanner, type ParticipantMatch } from '../../data/participant'
import { useRealtime } from '../../hooks/useRealtime'
import { ConnectionStatus } from '../../components/ui/ConnectionStatus'

type MatchStatus = ParticipantMatch['status']

const statusOrder: MatchStatus[] = ['called', 'in_progress', 'scheduled', 'finished']

function resultTone(
  kind: ParticipantMatch['resultKind'],
): 'gold' | 'red' | 'neutral' | 'ink' | 'softRed' {
  switch (kind) {
    case 'win':
      return 'softRed'
    case 'loss':
      return 'red'
    case 'draw':
      return 'neutral'
    case 'no_show':
      return 'softRed'
    case 'both_lose':
      return 'ink'
    case 'disqualification':
      return 'red'
    default:
      return 'neutral'
  }
}

function resultLabel(kind: ParticipantMatch['resultKind']): string {
  switch (kind) {
    case 'win':
      return 'Won'
    case 'loss':
      return 'Lost'
    case 'draw':
      return 'Draw'
    case 'no_show':
      return 'No-show'
    case 'both_lose':
      return 'Both lose'
    case 'disqualification':
      return 'DQ'
    default:
      return '—'
  }
}

function roundOutcomeLabel(
  outcome: 'win_a' | 'win_b' | 'draw',
  isTeamA: boolean,
): { label: string; tone: 'softRed' | 'red' | 'neutral' } {
  if (outcome === 'draw') return { label: 'Draw', tone: 'neutral' }
  const isWin =
    (outcome === 'win_a' && isTeamA) || (outcome === 'win_b' && !isTeamA)
  return { label: isWin ? 'Win' : 'Loss', tone: isWin ? 'softRed' : 'red' }
}

function formatMatchTime(order: number): string {
  return `Slot ${order}`
}

export function MatchesPage() {
  const [matches, setMatches] = useState<ParticipantMatch[]>([])
  const [nextMatch, setNextMatch] = useState<ParticipantMatch | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [allMatches, next] = await Promise.all([
        fetchMyMatches(),
        fetchNextMatchBanner(),
      ])
      setMatches(allMatches)
      setNextMatch(next?.match ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load matches')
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
    ],
    [],
  )

  // Realtime - only one channel, stable deps
  const { status, pollCount } = useRealtime({
    channelName: 'participant-matches',
    tables,
    onChange: loadData,
    pollingInterval: 15000,
    debug: false,
  })

  // Sort: upcoming first (called, in_progress, scheduled by order), then finished (latest first)
  const sortedMatches = [...matches].sort((a, b) => {
    const aIdx = statusOrder.indexOf(a.status)
    const bIdx = statusOrder.indexOf(b.status)
    if (aIdx !== bIdx) return aIdx - bIdx
    if (a.status === 'finished' && b.status === 'finished')
      return b.matchOrder - a.matchOrder
    return a.matchOrder - b.matchOrder
  })

  const upcomingMatches = sortedMatches.filter((m) => m.status !== 'finished')
  const pastMatches = sortedMatches.filter((m) => m.status === 'finished')

  if (loading) {
    return (
      <>
        <PageHeader
          title="Matches"
          description="Your team's matches and results."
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
          description="Your team's matches and results."
        />
        <ErrorState
          title="Matches not loaded"
          message={error}
          onRetry={() => window.location.reload()}
          className="mt-4"
        />
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Matches"
        description="Your team's matches and results."
        actions={<ConnectionStatus status={status} pollCount={pollCount} />}
      />

      {/* Next match — static emphasis. A pulsing banner competed with the
          status pills for attention and told the reader nothing new. */}
      {nextMatch && (
        <div className="mb-4 rounded-xl border-2 border-brand-600 bg-brand-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center rounded-full bg-brand-600 px-3 py-1 text-sm font-bold text-cream-50">
                NEXT MATCH
              </span>
              <div>
                <p className="font-semibold text-ink-900">
                  {nextMatch.opponentName} ·{' '}
                  {nextMatch.arenaName ??
                    `Dohyo ${nextMatch.arenaNumber ?? '?'}`}
                </p>
                <p className="text-xs text-ink-600">
                  {nextMatch.phaseLabel} · {formatMatchTime(nextMatch.matchOrder)}{' '}
                  · {nextMatch.status.replace('_', ' ')}
                </p>
              </div>
            </div>
            <StatusBadge status={nextMatch.status} />
          </div>
        </div>
      )}

      {/* Upcoming matches */}
      {upcomingMatches.length > 0 && (
        <section className="mb-6">
          <h3 className="mb-3 text-sm font-semibold text-ink-600">Upcoming</h3>
          <div className="space-y-3">
            {upcomingMatches.map((match) => (
              <MatchCard key={match.id} match={match} />
            ))}
          </div>
        </section>
      )}

      {/* Past matches */}
      {pastMatches.length > 0 && (
        <section>
          <h3 className="mb-3 text-sm font-semibold text-ink-600">Finished</h3>
          <div className="space-y-3">
            {pastMatches.map((match) => (
              <MatchCard key={match.id} match={match} />
            ))}
          </div>
        </section>
      )}

      {matches.length === 0 && (
        <Card className="mt-4">
          <p className="text-sm leading-relaxed text-ink-600">
            No matches scheduled yet. The admin creates Phase 1 pairings first,
            then group and knockout matches.
          </p>
        </Card>
      )}
    </>
  )
}

function MatchCard({ match }: { match: ParticipantMatch }) {
  const isFinished = match.status === 'finished'
  const resultKind = match.resultKind
  const showResult = isFinished && resultKind

  return (
    <Card
      className={`relative ${
        match.status === 'called' ? 'ring-2 ring-brand-500' : ''
      }`}
      title={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-ink-900">
              {match.opponentName}
            </span>
            <Badge tone="neutral">{match.phaseLabel}</Badge>
            {match.groupLabel && (
              <Badge tone="gold">Group {match.groupLabel}</Badge>
            )}
            {match.stage && match.stage !== match.phaseLabel && (
              <Badge tone="neutral">{match.stage}</Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            {match.arenaNumber && (
              <span className="font-mono text-xs text-ink-600">
                Dohyo {match.arenaNumber}
              </span>
            )}
            <StatusBadge status={match.status} />
            {showResult && (
              <Badge tone={resultTone(resultKind)}>{resultLabel(resultKind)}</Badge>
            )}
          </div>
        </div>
      }
      description={
        <p className="text-xs text-ink-500">
          {formatMatchTime(match.matchOrder)}
          {match.groupLabel && ` · Group ${match.groupLabel}`}
        </p>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-4 text-xs text-ink-600">
            {match.miniGamePoints !== 0 && (
              <span className="flex items-center gap-1 font-mono font-medium text-brand-700">
                Mini-game: {match.miniGamePoints >= 0 ? '+' : ''}
                {match.miniGamePoints}
              </span>
            )}
            {match.warningsCount > 0 && (
              <span className="flex items-center gap-1 font-medium text-brand-700">
                <WarningIcon className="h-3.5 w-3.5" />
                {match.warningsCount} warning
                {match.warningsCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          {isFinished && showResult && (
            <span className="text-xs font-medium text-ink-500">
              {match.points} pt{match.points === 1 ? '' : 's'}
            </span>
          )}
        </div>
      }
    >
      {/* Round-by-round scores */}
      {match.rounds.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-ink-600">Rounds:</span>
          {match.rounds.map((round) => {
            const { label, tone } = roundOutcomeLabel(
              round.outcome,
              match.isTeamA,
            )
            const sd = round.isSuddenDeath ? ' (SD)' : ''
            return (
              <Badge key={round.roundNumber} tone={tone} size="sm">
                R{round.roundNumber}: {label}
                {sd}
              </Badge>
            )
          })}
        </div>
      )}

      {/* Special outcome details */}
      {match.specialOutcome && (
        <div className="mt-3 text-sm text-ink-700">
          <span className="font-semibold">Special outcome:</span>{' '}
          {match.specialOutcome === 'no_show'
            ? match.specialOutcomeTeamId ===
              (match.isTeamA ? match.id : match.opponentId)
              ? 'Your team did not show up. Opponent awarded 3 points.'
              : 'Opponent did not show up. Your team awarded 3 points.'
            : match.specialOutcome === 'both_lose'
              ? 'Neither robot moved in any round. 0 points each.'
              : match.specialOutcome === 'disqualification'
                ? `Disqualification. Points awarded: ${match.points}.`
                : match.specialOutcome}
        </div>
      )}

      {/* Mini-game scores breakdown */}
      {match.miniGameScores.length > 0 && (
        <div className="mt-2 text-xs text-ink-600">
          <span className="font-semibold">Mini-game:</span>{' '}
          {match.miniGameScores.map((s, i) => (
            <span key={i} className="font-mono">
              {s.teamId === (match.isTeamA ? match.id : match.opponentId)
                ? 'You'
                : match.opponentName}
              : {s.points >= 0 ? '+' : ''}
              {s.points}
            </span>
          ))}
        </div>
      )}

      {/* Warnings breakdown */}
      {match.warnings.length > 0 && (
        <div className="mt-2 text-xs text-ink-600">
          <span className="font-semibold">Warnings:</span>
          <ul className="ml-4 list-disc space-y-1">
            {match.warnings.map((w, i) => (
              <li key={i}>
                {w.teamId === (match.isTeamA ? match.id : match.opponentId)
                  ? 'You'
                  : match.opponentName}
                : {w.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {match.rounds.length === 0 && !match.specialOutcome && !isFinished && (
        <p className="mt-3 text-xs text-ink-500">No rounds recorded yet.</p>
      )}
    </Card>
  )
}
