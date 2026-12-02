/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useAuth } from '../../auth/AuthProvider'
import {
  fetchMatchWithResults,
  upsertRound,
  upsertMiniGameScore,
  insertWarning,
  updateMatchBasics,
  setSpecialOutcome,
  clearSpecialOutcome,
  type RoundInput,
  type MiniGameScoreInput,
  type WarningInput,
  type SpecialOutcomeInput,
} from '../../data/adminActions'
import { deriveMatchResult, type StandingMatchInput } from '../../lib/standings'
import { fetchTeamOptions, type TeamOption } from '../../data/teams'
import { useRealtime } from '../../hooks/useRealtime'
import { ConnectionStatus } from '../../components/ui/ConnectionStatus'

const ROUND_OUTCOME_OPTIONS = [
  { value: 'win_a', label: 'Win A' },
  { value: 'win_b', label: 'Win B' },
  { value: 'draw', label: 'Draw' },
] as const

const DRAW_REASON_OPTIONS = [
  { value: 'push_out', label: 'Push-out' },
  { value: 'forfeit', label: 'Forfeit' },
  { value: 'malfunction', label: 'Malfunction' },
  { value: 'timeout', label: 'Timeout' },
  { value: 'mutual_agreement', label: 'Mutual agreement' },
  { value: 'no_movement', label: 'No movement' },
  { value: 'other', label: 'Other' },
] as const

const WARNING_REASON_OPTIONS = [
  { value: 'damaged_dohyo', label: 'Damaged dohyo' },
  { value: 'preparation_over_one_minute', label: 'Preparation > 1 min' },
  { value: 'early_start', label: 'Early start' },
  { value: 'other', label: 'Other' },
] as const

const SPECIAL_OUTCOME_OPTIONS = [
  { value: 'no_show', label: 'No-show' },
  { value: 'both_lose', label: 'Both lose' },
  { value: 'disqualification', label: 'Disqualification' },
] as const

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'offline_queued'

interface QueuedAction {
  id: string
  type: 'round' | 'minigame' | 'warning' | 'special' | 'status'
  payload: unknown
  timestamp: number
  retries: number
}

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
}

function useOfflineQueue() {
  const [queue, setQueue] = useState<QueuedAction[]>([])
  const [isOnline, setIsOnline] = useState(true)
  const processingRef = useRef(false)

  useEffect(() => {
    const stored = localStorage.getItem('jury_offline_queue')
    if (stored) {
      try {
        setQueue(JSON.parse(stored))
      } catch {
        localStorage.removeItem('jury_offline_queue')
      }
    }
  }, [])

  useEffect(() => {
    localStorage.setItem('jury_offline_queue', JSON.stringify(queue))
  }, [queue])

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    setIsOnline(navigator.onLine)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  const enqueue = useCallback((action: Omit<QueuedAction, 'id' | 'timestamp' | 'retries'>) => {
    const newAction: QueuedAction = {
      ...action,
      id: generateId(),
      timestamp: Date.now(),
      retries: 0,
    }
    setQueue((prev) => [...prev, newAction])
    return newAction.id
  }, [])

  const remove = useCallback((id: string) => {
    setQueue((prev) => prev.filter((a) => a.id !== id))
  }, [])

  const incrementRetries = useCallback((id: string) => {
    setQueue((prev) => prev.map((a) => (a.id === id ? { ...a, retries: a.retries + 1 } : a)))
  }, [])

  const processQueue = useCallback(async (execute: (action: QueuedAction) => Promise<void>) => {
    if (processingRef.current || queue.length === 0 || !isOnline) return
    processingRef.current = true

    for (const action of queue) {
      if (!isOnline) break
      try {
        await execute(action)
        remove(action.id)
      } catch (error) {
        console.error('Failed to process queued action:', error)
        if (action.retries >= 3) {
          remove(action.id)
        } else {
          incrementRetries(action.id)
        }
      }
    }
    processingRef.current = false
  }, [queue, isOnline, remove, incrementRetries])

  return { queue, enqueue, remove, processQueue, isOnline }
}

function useMatchTimer(matchStatus: string, _matchId: string | null) {
  const [timeLeft, setTimeLeft] = useState(0)
  const [isRunning, setIsRunning] = useState(false)
  const [timerType, setTimerType] = useState<'called' | 'between_rounds' | null>(null)
  const intervalRef = useRef<number | null>(null)

  const startTimer = useCallback((type: 'called' | 'between_rounds') => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    const duration = type === 'called' ? 120 : 60
    setTimeLeft(duration)
    setTimerType(type)
    setIsRunning(true)
    intervalRef.current = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          if (intervalRef.current) clearInterval(intervalRef.current)
          setIsRunning(false)
          return 0
        }
        return prev - 1
      })
    }, 1000)
  }, [])

  const stopTimer = useCallback(() => {
    if (intervalRef.current) clearInterval(intervalRef.current)
    intervalRef.current = null
    setIsRunning(false)
    setTimerType(null)
    setTimeLeft(0)
  }, [])

  const formatTime = useCallback((seconds: number) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}:${s.toString().padStart(2, '0')}`
  }, [])

  useEffect(() => {
    if (matchStatus === 'called' && !isRunning) {
      startTimer('called')
    } else if (matchStatus === 'in_progress' && timerType === 'called') {
      stopTimer()
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [matchStatus, isRunning, timerType, startTimer, stopTimer])

  return { timeLeft, isRunning, timerType, formatTime, startTimer, stopTimer }
}

export function MatchPage() {
  const { matchId } = useParams()
  const navigate = useNavigate()
  useAuth()

  const [match, setMatch] = useState<any>(null)
  const [teams, setTeams] = useState<TeamOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  const [pendingRound, setPendingRound] = useState<{
    roundNumber: number
    outcome: 'win_a' | 'win_b' | 'draw'
    reason?: string
  } | null>(null)
  const [showRoundConfirm, setShowRoundConfirm] = useState(false)

  const [pendingMiniGame, setPendingMiniGame] = useState<{
    teamId: string
    points: number
  } | null>(null)
  const [showMiniGameConfirm, setShowMiniGameConfirm] = useState(false)

  const [pendingWarning, setPendingWarning] = useState<{
    teamId: string
    reason: string
    note?: string
  } | null>(null)
  const [showWarningConfirm, setShowWarningConfirm] = useState(false)

  const [showSpecialOutcome, setShowSpecialOutcome] = useState(false)
  const [pendingSpecial, setPendingSpecial] = useState<SpecialOutcomeInput | null>(null)

  const [showFinishConfirm, setShowFinishConfirm] = useState(false)
  const [finishError, setFinishError] = useState<string | null>(null)

  const { queue, enqueue, processQueue, isOnline } = useOfflineQueue()

  const { timeLeft, isRunning: timerRunning, timerType, formatTime, startTimer, stopTimer } =
    useMatchTimer(match?.status ?? '', matchId ?? null)

  const teamNames = useMemo(
    () => new Map(teams.map((t) => [t.id, t.name])),
    [teams]
  )

  const currentRoundNumber = useMemo(() => {
    if (!match?.rounds) return 1
    return (match.rounds.length ?? 0) + 1
  }, [match?.rounds])

  const derivedMatch = useMemo(() => {
    if (!match) return null
    const input: StandingMatchInput = {
      id: match.id,
      teamAId: match.team_a_id,
      teamBId: match.team_b_id,
      status: match.status as any,
      matchType: match.match_type,
      roundFormat: match.round_format,
      specialOutcome: match.special_outcome,
      specialOutcomeTeamId: match.special_outcome_team_id,
      awardedPointsA: match.awarded_points_a,
      awardedPointsB: match.awarded_points_b,
      rounds: match.rounds?.map((r: any) => ({
        roundNumber: r.round_number,
        outcome: r.outcome,
        isSuddenDeath: r.is_sudden_death,
      })),
      miniGameScores: match.miniGameScores?.map((s: any) => ({
        teamId: s.team_id,
        points: s.points,
      })),
      warnings: match.warnings?.map((w: any) => ({
        teamId: w.team_id,
      })),
    }
    return deriveMatchResult(input)
  }, [match])

  const majority = useMemo(() => {
    if (!match) return 2
    const format = match.round_format === 5 ? 5 : 3
    return Math.ceil(format / 2)
  }, [match?.round_format])

  const isMatchDecided = derivedMatch?.earlyStopped ?? false
  const isKnockout = match?.match_type === 'knockout' || match?.match_type === 'playoff'

  const canEnterRounds = match?.status === 'in_progress' && !isMatchDecided && !match?.special_outcome
  const canEnterMiniGame =
    match?.status === 'in_progress' &&
    (isMatchDecided || (match?.round_format === 3 && currentRoundNumber > 3) || (match?.round_format === 5 && currentRoundNumber > 5))

  const loadMatch = useCallback(async () => {
    if (!matchId) return
    setLoading(true)
    setError(null)
    try {
      const [matchData, teamsData] = await Promise.all([
        fetchMatchWithResults(matchId),
        fetchTeamOptions(),
      ])
      setMatch(matchData.match)
      setTeams(teamsData)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load match')
    } finally {
      setLoading(false)
    }
  }, [matchId])

  // Stable tables list based on matchId
  const tables = useMemo(
    () =>
      matchId
        ? [
            { table: 'matches', filter: `id=eq.${matchId}` },
            { table: 'match_rounds', filter: `match_id=eq.${matchId}` },
            { table: 'mini_game_scores', filter: `match_id=eq.${matchId}` },
            { table: 'warnings', filter: `match_id=eq.${matchId}` },
          ]
        : [],
    [matchId]
  )

  // Realtime - only one channel per matchId, stable deps
  const { status, pollCount } = useRealtime({
    channelName: `jury-match-${matchId}`,
    tables,
    onChange: loadMatch,
    pollingInterval: 10000,
    debug: false,
  })

  useEffect(() => {
    if (!isOnline && queue.length > 0) {
      const handleOnline = () => {
        processQueue(async (action) => {
          switch (action.type) {
            case 'round':
              await upsertRound(matchId!, action.payload as RoundInput)
              break
            case 'minigame':
              await upsertMiniGameScore(matchId!, action.payload as MiniGameScoreInput)
              break
            case 'warning':
              await insertWarning(matchId!, action.payload as WarningInput)
              break
            case 'special':
              await setSpecialOutcome(matchId!, action.payload as SpecialOutcomeInput)
              break
            case 'status':
              await updateMatchBasics(matchId!, action.payload as any)
              break
          }
        })
        window.removeEventListener('online', handleOnline)
      }
      window.addEventListener('online', handleOnline)
    }
  }, [isOnline, queue, processQueue, matchId])

  async function submitRound() {
    if (!pendingRound || !matchId) return
    setSubmittingId(pendingRound.roundNumber.toString())
    setSaveStatus('saving')
    try {
      const round: RoundInput = {
        roundNumber: pendingRound.roundNumber,
        outcome: pendingRound.outcome,
        reason: pendingRound.reason,
      }
      enqueue({ type: 'round', payload: round })
      await upsertRound(matchId, round)
      setSaveStatus('saved')
      setPendingRound(null)
      setShowRoundConfirm(false)
      await loadMatch()
    } catch (err) {
      setSaveStatus('error')
      setError(err instanceof Error ? err.message : 'Failed to save round')
    } finally {
      setSubmittingId(null)
      setTimeout(() => setSaveStatus('idle'), 2000)
    }
  }

  async function submitMiniGame() {
    if (!pendingMiniGame || !matchId) return
    setSubmittingId(`minigame-${pendingMiniGame.teamId}`)
    setSaveStatus('saving')
    try {
      const score: MiniGameScoreInput = {
        teamId: pendingMiniGame.teamId,
        points: pendingMiniGame.points,
      }
      enqueue({ type: 'minigame', payload: score })
      await upsertMiniGameScore(matchId, score)
      setSaveStatus('saved')
      setPendingMiniGame(null)
      setShowMiniGameConfirm(false)
      await loadMatch()
    } catch (err) {
      setSaveStatus('error')
      setError(err instanceof Error ? err.message : 'Failed to save mini-game score')
    } finally {
      setSubmittingId(null)
      setTimeout(() => setSaveStatus('idle'), 2000)
    }
  }

  async function submitWarning() {
    if (!pendingWarning || !matchId) return
    setSubmittingId(`warning-${pendingWarning.teamId}`)
    setSaveStatus('saving')
    try {
      const warning: WarningInput = {
        teamId: pendingWarning.teamId,
        reason: pendingWarning.reason,
        note: pendingWarning.note,
      }
      enqueue({ type: 'warning', payload: warning })
      await insertWarning(matchId, warning)
      setSaveStatus('saved')
      setPendingWarning(null)
      setShowWarningConfirm(false)
      await loadMatch()
    } catch (err) {
      setSaveStatus('error')
      setError(err instanceof Error ? err.message : 'Failed to save warning')
    } finally {
      setSubmittingId(null)
      setTimeout(() => setSaveStatus('idle'), 2000)
    }
  }

  async function applySpecialOutcome() {
    if (!pendingSpecial || !matchId) return
    setSubmittingId('special')
    setSaveStatus('saving')
    try {
      const input: SpecialOutcomeInput = {
        type: pendingSpecial.type,
        teamId: pendingSpecial.teamId,
        awardedPointsA: pendingSpecial.awardedPointsA,
        awardedPointsB: pendingSpecial.awardedPointsB,
      }
      enqueue({ type: 'special', payload: input })
      await setSpecialOutcome(matchId, input)
      setSaveStatus('saved')
      setPendingSpecial(null)
      setShowSpecialOutcome(false)
      await loadMatch()
    } catch (err) {
      setSaveStatus('error')
      setError(err instanceof Error ? err.message : 'Failed to apply special outcome')
    } finally {
      setSubmittingId(null)
      setTimeout(() => setSaveStatus('idle'), 2000)
    }
  }

  async function startMatch() {
    if (!matchId) return
    setSubmittingId('start')
    setSaveStatus('saving')
    try {
      enqueue({ type: 'status', payload: { status: 'in_progress' } })
      await updateMatchBasics(matchId, {
        arenaId: match.arena_id,
        status: 'in_progress',
        teamAId: match.team_a_id,
        teamBId: match.team_b_id,
        matchOrder: match.match_order,
      })
      setSaveStatus('saved')
      startTimer('between_rounds')
      await loadMatch()
    } catch (err) {
      setSaveStatus('error')
      setError(err instanceof Error ? err.message : 'Failed to start match')
    } finally {
      setSubmittingId(null)
      setTimeout(() => setSaveStatus('idle'), 2000)
    }
  }

  async function finishMatch() {
    if (!matchId) return
    setFinishError(null)
    if (derivedMatch?.kind === 'draw' && isKnockout) {
      setFinishError('Knockout match cannot finish as a draw. Enter mini-game or sudden-death round.')
      return
    }
    setSubmittingId('finish')
    setSaveStatus('saving')
    try {
      enqueue({ type: 'status', payload: { status: 'finished' } })
      await updateMatchBasics(matchId, {
        arenaId: match.arena_id,
        status: 'finished',
        teamAId: match.team_a_id,
        teamBId: match.team_b_id,
        matchOrder: match.match_order,
      })
      setSaveStatus('saved')
      stopTimer()
      setShowFinishConfirm(false)
      await loadMatch()
      setNotice('Match finished successfully')
    } catch (err) {
      setSaveStatus('error')
      setFinishError(err instanceof Error ? err.message : 'Failed to finish match')
    } finally {
      setSubmittingId(null)
      setTimeout(() => setSaveStatus('idle'), 2000)
    }
  }

  if (loading) {
    return (
      <>
        <PageHeader title="Match" description="Enter results for your assigned arena." />
        <LoadingState label="Loading match…" className="py-12" />
      </>
    )
  }

  if (error) {
    return (
      <>
        <PageHeader title="Match" description="Enter results for your assigned arena." />
        <ErrorState title="Match could not load" message={error} onRetry={loadMatch} />
      </>
    )
  }

  if (!match) {
    return (
      <>
        <PageHeader title="Match" description="Enter results for your assigned arena." />
        <Card>
          <p className="text-center text-ink-600 py-8">No match assigned to this arena.</p>
        </Card>
      </>
    )
  }

  const teamAName = teamNames.get(match.team_a_id) ?? match.team_a_id
  const teamBName = teamNames.get(match.team_b_id) ?? match.team_b_id

  return (
    <>
      <PageHeader
        title={`Dohyo ${match.arena_id ? `#${match.arena_id}` : '—'} — ${match.stage}`}
        description={`Slot ${match.match_order} · ${match.status.replace('_', ' ')}`}
        actions={<ConnectionStatus status={status} pollCount={pollCount} />}
      />

      {notice && (
        <div role="status" className="mb-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800">
          {notice}
        </div>
      )}

      <div className="space-y-4">
        {/* Match Header - Large Team Names */}
        <Card className="relative overflow-hidden">
          <div className="relative grid gap-4 sm:grid-cols-3 items-center p-6">
            <div className="text-center">
              <p className="text-sm font-semibold text-ink-500">Team A</p>
              <p className="mt-1 font-display text-3xl sm:text-4xl text-ink-900 break-words">{teamAName}</p>
              {derivedMatch && (
                <p className="mt-2 text-sm font-mono tabular-nums text-brand-700">
                  Rounds: {derivedMatch.roundsA} / {majority}
                </p>
              )}
            </div>

            <div className="flex flex-col items-center justify-center gap-4 sm:flex-row">
              <StatusBadge status={match.status as any} />

              {/* Timer Display */}
              {timerRunning && (
                <div className="flex items-center gap-2 rounded-full bg-brand-600/10 px-4 py-2 border border-brand-600/30">
                  <span className="text-sm font-semibold text-brand-700">
                    {timerType === 'called' ? 'Match starts in' : 'Next round in'}
                  </span>
                  <span className="font-mono text-xl font-black tabular-nums text-brand-800">
                    {formatTime(timeLeft)}
                  </span>
                </div>
              )}

              <div className="flex items-center gap-3 text-center">
                <span className="font-display text-4xl text-ink-900">VS</span>
              </div>
            </div>

            <div className="text-center">
              <p className="text-sm font-semibold text-ink-500">Team B</p>
              <p className="mt-1 font-display text-3xl sm:text-4xl text-ink-900 break-words">{teamBName}</p>
              {derivedMatch && (
                <p className="mt-2 text-sm font-mono tabular-nums text-brand-700">
                  Rounds: {derivedMatch.roundsB} / {majority}
                </p>
              )}
            </div>
          </div>
        </Card>

        {/* Save Status Indicator */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            {saveStatus === 'saving' && (
              <span className="flex items-center gap-1.5 text-sm font-medium text-brand-700">
                <span className="w-2 h-2 rounded-full bg-brand-600" />
                Saving…
              </span>
            )}
            {saveStatus === 'saved' && (
              <span className="flex items-center gap-1.5 text-sm font-medium text-gold-700">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                Saved
              </span>
            )}
            {saveStatus === 'error' && (
              <span className="flex items-center gap-1.5 text-sm font-medium text-brand-700">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
                NOT SAVED
              </span>
            )}
            {queue.length > 0 && !isOnline && (
              <span className="flex items-center gap-1.5 text-sm font-medium text-ink-600">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                </svg>
                {queue.length} queued offline
              </span>
            )}
          </div >
          {match.status !== 'finished' && (
            <Button variant="ghost" onClick={() => navigate('/jury')}>
              Back to arena
            </Button>
          )}
        </div >

        {/* Round Entry Section */}
        <Card title="Rounds" description={`Best of ${match.round_format} — first to ${majority}`}>
          {match.status === 'scheduled' && (
            <div className="text-center py-6 text-ink-600">
              <p className="font-medium">Match is scheduled. Wait for the caller to announce it.</p>
            </div >
          )}

          {match.status === 'called' && (
            <div className="text-center py-6">
              <p className="text-sm text-ink-600 mb-4">Match has been called. Start the match to begin entering rounds.</p>
              <Button onClick={startMatch} disabled={saveStatus === 'saving'} className="w-full sm:w-auto">
                {saveStatus === 'saving' && submittingId === 'start' ? 'Starting…' : 'Start Match'}
              </Button>
            </div >
          )}

          {match.status === 'in_progress' && !match.special_outcome && (
            <>
              {!isMatchDecided && canEnterRounds && (
                <>
                  <div className="space-y-3 mb-4">
                    <p className="text-sm font-medium text-ink-700">
                      Round {currentRoundNumber} of {match.round_format}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-3">
                      {ROUND_OUTCOME_OPTIONS.map((opt) => (
                        <Button
                          key={opt.value}
                          variant="secondary"
                          className="min-h-14 text-lg font-semibold"
                          onClick={() => {
                            setPendingRound({ roundNumber: currentRoundNumber, outcome: opt.value as any })
                            setShowRoundConfirm(true)
                          }}
                          disabled={saveStatus === 'saving'}
                        >
                          {opt.label}
                        </Button>
                      ))}
                    </div >
                  </div>
                </>
              )}

              {isMatchDecided && (
                <div className="rounded-lg border-2 border-gold-500 bg-gold-50 p-4 text-center">
                  <p className="font-bold text-gold-800">Match decided on rounds!</p>
                  <p className="text-sm text-gold-700 mt-1">
                    {derivedMatch?.winnerTeamId
                      ? `${teamNames.get(derivedMatch.winnerTeamId)} wins ${derivedMatch.roundsA}-${derivedMatch.roundsB}`
                      : 'Proceed to mini-game'}
                  </p>
                  <p className="text-xs text-gold-600 mt-2">Enter mini-game scores below.</p>
                </div >
              )}

              {match.rounds && match.rounds.length > 0 && (
                <div className="border-t border-cream-200 pt-4">
                  <p className="text-sm font-semibold text-ink-500 mb-2">Entered Rounds</p>
                  <div className="space-y-2">
                    {match.rounds
                      .slice()
                      .sort((a: any, b: any) => a.round_number - b.round_number)
                      .map((round: any) => (
                        <div
                          key={round.round_number}
                          className="flex items-center justify-between rounded-lg border border-cream-300 bg-cream-50 px-3 py-2 text-sm"
                        >
                          <span className="font-mono text-ink-700">Round {round.round_number}</span>
                          <Badge
                            tone={
                              round.outcome === 'win_a'
                                ? 'gold'
                                : round.outcome === 'win_b'
                                ? 'softRed'
                                : 'neutral'
                            }
                          >
                            {round.outcome === 'win_a'
                              ? 'Team A'
                              : round.outcome === 'win_b'
                              ? 'Team B'
                              : 'Draw'}
                          </Badge>
                          {round.reason && (
                            <span className="text-xs text-ink-500">{round.reason.replace(/_/g, ' ')}</span>
                          )}
                          {round.is_sudden_death && (
                            <Badge tone="red" className="ml-2">Sudden Death</Badge>
                          )}
                        </div >
                      ))}
                  </div >
                </div >
              )}
            </>
          )}

          {match.status === 'finished' && (
            <div className="text-center py-6 text-ink-600">
              <p className="font-medium">Match finished.</p>
              {derivedMatch && (
                <p className="mt-2 text-sm">
                  Result: {derivedMatch.kind.replace('_', ' ').toUpperCase()}
                  {derivedMatch.winnerTeamId && ` — Winner: ${teamNames.get(derivedMatch.winnerTeamId)}`}
                </p>
              )}
            </div >
          )}
        </Card>

        {/* Round Confirmation Modal */}
        {showRoundConfirm && pendingRound && (
          <Modal
            title="Confirm Round Entry"
            description="Verify the round outcome and reason before it is permanently saved and audited."
            onClose={() => {
              setShowRoundConfirm(false)
              setPendingRound(null)
            }}
            footer={
              <>
                <Button variant="ghost" onClick={() => { setShowRoundConfirm(false); setPendingRound(null) }}>
                  Cancel
                </Button>
                <Button onClick={submitRound} disabled={saveStatus === 'saving'}>
                  {saveStatus === 'saving' ? 'Saving…' : 'Submit Round'}
                </Button>
              </>
            }
          >
            <div className="space-y-4">
              <div className="rounded-lg border border-brand-600/30 bg-brand-100/50 p-4">
                <p className="font-semibold text-ink-900">Round {pendingRound.roundNumber}</p>
                <p className="mt-1 text-lg font-bold text-brand-800">
                  {ROUND_OUTCOME_OPTIONS.find((o) => o.value === pendingRound.outcome)?.label}
                </p>
              </div >
              {pendingRound.outcome === 'draw' && (
                <div className="space-y-2">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink-600">
                    Draw Reason
                    <select
                      value={pendingRound.reason ?? ''}
                      onChange={(e) => setPendingRound({ ...pendingRound, reason: e.target.value || undefined })}
                      className="min-h-10 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-600"
                    >
                      <option value="">Select reason</option>
                      {DRAW_REASON_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div >
              )}
              <p className="text-xs text-ink-500">
                This will be recorded permanently and audited. Verify the round number and outcome before submitting.
              </p>
            </div >
          </Modal>
        )}

        {/* Mini-game Section */}
        {canEnterMiniGame && (
          <Card title="Mini-game" description="Enter final totals (negatives allowed)">
            <div className="space-y-4">
              {[match.team_a_id, match.team_b_id].map((teamId) => (
                <div key={teamId} className="rounded-lg border border-cream-300 bg-cream-50 p-4">
                  <p className="font-semibold text-ink-900">{teamNames.get(teamId) ?? teamId}</p>
                  <div className="mt-2 flex items-center gap-3">
                    <input
                      type="number"
                      step={1}
                      defaultValue={
                        match.miniGameScores?.find((s: any) => s.team_id === teamId)?.points ?? 0
                      }
                      onBlur={(e) => {
                        const points = Number(e.target.value)
                        setPendingMiniGame({ teamId, points })
                        setShowMiniGameConfirm(true)
                      }}
                      className="w-28 min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-lg tabular-nums text-ink-900 focus:border-brand-600 font-semibold"
                      disabled={saveStatus === 'saving'}
                    />
                    {match.miniGameScores?.some((s: any) => s.team_id === teamId) && (
                      <span className="text-xs text-gold-700 font-medium">Saved</span>
                    )}
                  </div >
                </div >
              ))}
            </div >
          </Card>
        )}

        {/* Mini-game Confirmation Modal */}
        {showMiniGameConfirm && pendingMiniGame && (
          <Modal
            title="Confirm Mini-game Score"
            description="Verify the score before submission."
            onClose={() => {
              setShowMiniGameConfirm(false)
              setPendingMiniGame(null)
            }}
            footer={
              <>
                <Button variant="ghost" onClick={() => { setShowMiniGameConfirm(false); setPendingMiniGame(null) }}>
                  Cancel
                </Button>
                <Button onClick={submitMiniGame} disabled={saveStatus === 'saving'}>
                  {saveStatus === 'saving' ? 'Saving…' : 'Submit Score'}
                </Button>
              </>
            }
          >
            <div className="space-y-2">
              <p className="font-semibold text-ink-900">{teamNames.get(pendingMiniGame.teamId) ?? pendingMiniGame.teamId}</p>
              <p className="text-3xl font-bold tabular-nums text-brand-800">{pendingMiniGame.points}</p>
              <p className="text-xs text-ink-500">This will be recorded permanently and audited.</p>
            </div >
          </Modal>
        )}

        {/* Warnings Section */}
        {match.status === 'in_progress' && !match.special_outcome && (
          <Card title="Warnings" description="Per team, per match">
            <div className="space-y-3">
              {[match.team_a_id, match.team_b_id].map((teamId) => (
                <div key={teamId} className="rounded-lg border border-cream-300 bg-cream-50 p-3">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-ink-900">{teamNames.get(teamId) ?? teamId}</p>
                    <Button
                      variant="secondary"
                      className="min-h-11 px-5 py-2.5 text-sm font-semibold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => {
                        setPendingWarning({ teamId, reason: WARNING_REASON_OPTIONS[0].value })
                        setShowWarningConfirm(true)
                      }}
                      disabled={saveStatus === 'saving'}
                    >
                      + Warning
                    </Button>
                  </div >
                  {match.warnings
                    ?.filter((w: any) => w.team_id === teamId)
                    .map((warning: any) => (
                      <div key={warning.id} className="mt-2 flex items-center gap-2 text-sm text-ink-700">
                        <Badge tone="softRed">{warning.reason.replace(/_/g, ' ')}</Badge>
                        {warning.note && <span className="text-xs text-ink-500">{warning.note}</span>}
                      </div>
                    ))}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Warning Confirmation Modal */}
        {showWarningConfirm && pendingWarning && (
          <Modal
            title="Add Warning"
            description="Verify the warning details before submission."
            onClose={() => {
              setShowWarningConfirm(false)
              setPendingWarning(null)
            }}
            footer={
              <>
                <Button variant="ghost" onClick={() => { setShowWarningConfirm(false); setPendingWarning(null) }}>
                  Cancel
                </Button>
                <Button onClick={submitWarning} disabled={saveStatus === 'saving'}>
                  {saveStatus === 'saving' ? 'Adding…' : 'Add Warning'}
                </Button>
              </>
            }
          >
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submitWarning() }}>
              <label className="flex flex-col gap-1 text-xs font-semibold text-ink-600">
                Team
                <select
                  value={pendingWarning.teamId}
                  onChange={(e) => setPendingWarning({ ...pendingWarning, teamId: e.target.value })}
                  className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-600"
                  disabled
                >
                  <option value={match.team_a_id}>{teamNames.get(match.team_a_id) ?? match.team_a_id}</option>
                  <option value={match.team_b_id}>{teamNames.get(match.team_b_id) ?? match.team_b_id}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-ink-600">
                Reason
                <select
                  value={pendingWarning.reason}
                  onChange={(e) => setPendingWarning({ ...pendingWarning, reason: e.target.value })}
                  className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-600"
                >
                  {WARNING_REASON_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-ink-600">
                Note (optional)
                <input
                  type="text"
                  value={pendingWarning.note ?? ''}
                  onChange={(e) => setPendingWarning({ ...pendingWarning, note: e.target.value })}
                  placeholder="Additional details"
                  className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-600"
                />
              </label>
              <p className="text-xs text-ink-500">This will be recorded permanently and audited.</p>
            </form>
          </Modal>
        )}

        {/* Special Outcomes Section */}
        {match.status === 'in_progress' && (
          <Card title="Special Outcomes" description="Requires confirmation — overrides round results">
            <div className="space-y-3">
              {SPECIAL_OUTCOME_OPTIONS.map((opt) => {
                const isKnockoutMatch = isKnockout
                const disabled = isKnockoutMatch && opt.value === 'both_lose'
                return (
                  <Button
                    key={opt.value}
                    variant={opt.value === 'disqualification' ? 'secondary' : opt.value === 'no_show' ? 'secondary' : 'secondary'}
                    className="w-full justify-start"
                    onClick={() => {
                      const input: SpecialOutcomeInput = { type: opt.value as any }
                      if (opt.value === 'no_show' || opt.value === 'disqualification') {
                        input.teamId = match.team_a_id
                      }
                      if (opt.value === 'disqualification') {
                        input.awardedPointsA = 0
                        input.awardedPointsB = 0
                      }
                      setPendingSpecial(input)
                      setShowSpecialOutcome(true)
                    }}
                    disabled={saveStatus === 'saving' || disabled || match.special_outcome === opt.value}
                  >
                    {opt.label}
                    {disabled && <span className="ml-2 text-xs text-ink-500">(not allowed in knockout)</span>}
                    {match.special_outcome === opt.value && (
                      <Badge tone="gold" className="ml-2">Active</Badge>
                    )}
                  </Button>
                )
              })}
              {match.special_outcome && (
                <Button
                  variant="ghost"
                  className="w-full justify-start text-brand-700"
                  onClick={async () => {
                    setSubmittingId('clear-special')
                    setSaveStatus('saving')
                    try {
                      await clearSpecialOutcome(matchId!)
                      setSaveStatus('saved')
                      await loadMatch()
                    } catch (err) {
                      setSaveStatus('error')
                      setError(err instanceof Error ? err.message : 'Failed to clear special outcome')
                    } finally {
                      setSubmittingId(null)
                      setTimeout(() => setSaveStatus('idle'), 2000)
                    }
                  }}
                >
                  Clear special outcome
                </Button>
              )}
            </div >
          </Card>
        )}

        {/* Special Outcome Modal */}
        {showSpecialOutcome && pendingSpecial && (
          <Modal
            title={`Confirm ${SPECIAL_OUTCOME_OPTIONS.find((o) => o.value === pendingSpecial.type)?.label}`}
            description="Verify the special outcome details before submission."
            onClose={() => {
              setShowSpecialOutcome(false)
              setPendingSpecial(null)
            }}
            footer={
              <>
                <Button variant="ghost" onClick={() => { setShowSpecialOutcome(false); setPendingSpecial(null) }}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={applySpecialOutcome} disabled={saveStatus === 'saving'}>
                  {saveStatus === 'saving' ? 'Applying…' : 'Apply'}
                </Button>
              </>
            }
          >
            <div className="space-y-4">
              <div className="rounded-lg border-2 border-brand-600/30 bg-brand-100/50 p-4">
                <p className="font-semibold text-ink-900">
                  {SPECIAL_OUTCOME_OPTIONS.find((o) => o.value === pendingSpecial.type)?.label}
                </p>
                <p className="mt-1 text-sm text-ink-700">
                  {pendingSpecial.type === 'no_show' &&
                    `${teamNames.get(pendingSpecial.teamId ?? match.team_a_id) ?? 'Team'} marked as no-show. Opponent receives 3 points, both mini-game scores zeroed.`}
                  {pendingSpecial.type === 'both_lose' &&
                    'Both teams receive 0 points. Mini-game scores preserved. NOT ALLOWED in knockout.'}
                  {pendingSpecial.type === 'disqualification' &&
                    `Disqualification with admin-awarded points. Team A: ${pendingSpecial.awardedPointsA ?? 0}, Team B: ${pendingSpecial.awardedPointsB ?? 0}`}
                </p>
              </div >
              {(pendingSpecial.type === 'no_show' || pendingSpecial.type === 'disqualification') && (
                <label className="flex flex-col gap-1 text-xs font-semibold text-ink-600">
                  Team
                  <select
                    value={pendingSpecial.teamId ?? ''}
                    onChange={(e) => setPendingSpecial({ ...pendingSpecial, teamId: e.target.value || null })}
                    className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm text-ink-900 focus:border-brand-600"
                  >
                    <option value="">Select team</option>
                    <option value={match.team_a_id}>{teamNames.get(match.team_a_id) ?? match.team_a_id}</option>
                    <option value={match.team_b_id}>{teamNames.get(match.team_b_id) ?? match.team_b_id}</option>
                  </select>
                </label>
              )}
              {pendingSpecial.type === 'disqualification' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink-600">
                    Awarded points — Team A
                    <input
                      type="number"
                      step={1}
                      min={0}
                      value={pendingSpecial.awardedPointsA ?? 0}
                      onChange={(e) => setPendingSpecial({ ...pendingSpecial, awardedPointsA: Number(e.target.value) })}
                      className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm tabular-nums text-ink-900 focus:border-brand-600"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-ink-600">
                    Awarded points — Team B
                    <input
                      type="number"
                      step={1}
                      min={0}
                      value={pendingSpecial.awardedPointsB ?? 0}
                      onChange={(e) => setPendingSpecial({ ...pendingSpecial, awardedPointsB: Number(e.target.value) })}
                      className="min-h-11 rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-sm tabular-nums text-ink-900 focus:border-brand-600"
                    />
                  </label>
                </div >
              )}
              <p className="text-xs text-brand-700 font-medium">
                This overrides all round results and is permanently audited. Confirm carefully.
              </p>
            </div >
          </Modal>
        )}

        {/* Finish Match Section */}
        {match.status === 'in_progress' && !match.special_outcome && (
          <Card title="Finish Match" description="Confirm the computed result before finishing">
            {derivedMatch && (
              <div className="space-y-4">
                <div className="rounded-lg border border-brand-600/30 bg-brand-100/50 p-4">
                  <p className="font-semibold text-ink-900">Computed Result</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div>
                      <p className="text-sm font-semibold text-ink-500">Outcome</p>
                      <p className="font-bold text-lg text-brand-800 capitalize">
                        {derivedMatch.kind.replace('_', ' ')}
                      </p>
                    </div >
                    <div>
                      <p className="text-sm font-semibold text-ink-500">Winner</p>
                      <p className="font-bold text-lg text-ink-900">
                        {derivedMatch.winnerTeamId
                          ? teamNames.get(derivedMatch.winnerTeamId) ?? derivedMatch.winnerTeamId
                          : derivedMatch.kind === 'draw'
                          ? 'Draw'
                          : 'None'}
                      </p>
                    </div >
                    <div>
                      <p className="text-sm font-semibold text-ink-500">Points</p>
                      <p className="font-bold text-lg text-ink-900">
                        {teamAName}: {derivedMatch.pointsA} — {teamBName}: {derivedMatch.pointsB}
                      </p>
                    </div >
                    <div>
                      <p className="text-sm font-semibold text-ink-500">Mini-game</p>
                      <p className="font-bold text-lg text-ink-900">
                        {teamAName}: {derivedMatch.miniGamePointsA} — {teamBName}: {derivedMatch.miniGamePointsB}
                      </p>
                    </div >
                  </div >
                  {derivedMatch.earlyStopped && (
                    <p className="mt-2 text-sm text-gold-700 font-medium">
                      Match stopped early — majority reached at round {derivedMatch.roundsPlayed}
                    </p>
                  )}
                  {isKnockout && derivedMatch.kind === 'draw' && (
                    <p className="mt-2 text-sm text-brand-700 font-medium">
                      Knockout match cannot finish as a draw. Enter mini-game scores or sudden-death round.
                    </p>
                  )}
                </div >

                <Button
                  onClick={() => setShowFinishConfirm(true)}
                  disabled={saveStatus === 'saving' || (isKnockout && derivedMatch?.kind === 'draw')}
                  className="w-full"
                >
                  {match.status === 'finished' ? 'Finished' : 'Finish Match'}
                </Button>
              </div >
            )}
          </Card>
        )}

        {/* Finish Confirmation Modal */}
        {showFinishConfirm && (
          <Modal
            title="Confirm Finish"
            description="Verify the computed result before finalizing the match status."
            onClose={() => setShowFinishConfirm(false)}
            footer={
              <>
                <Button variant="ghost" onClick={() => setShowFinishConfirm(false)}>
                  Cancel
                </Button>
                <Button variant="danger" onClick={finishMatch} disabled={saveStatus === 'saving'}>
                  {saveStatus === 'saving' ? 'Finishing…' : 'Finish Match'}
                </Button>
              </>
            }
          >
            {finishError && (
              <div className="mb-4 rounded-lg border border-brand-600/40 bg-brand-100 px-3 py-2 text-sm font-medium text-brand-800">
                {finishError}
              </div >
            )}
            <div className="space-y-2">
              <p className="font-semibold text-ink-900">This will mark the match as finished.</p>
              <p className="text-sm text-ink-600">
                Status: <span className="font-mono">{match.status} → finished</span>
              </p>
              <p className="text-xs text-ink-500">
                The result is computed from entered rounds, mini-game, and warnings. You cannot type the final result.
              </p>
              {isKnockout && derivedMatch?.kind === 'draw' && (
                <p className="text-xs text-brand-700 font-medium">
                  Cannot finish: knockout match is undecided.
                </p>
              )}
            </div >
          </Modal>
        )}

        {/* Sudden Death Prompt for Knockout */}
        {isKnockout && match.status === 'in_progress' && derivedMatch?.kind === 'draw' && canEnterRounds && (
          <Card title="Sudden Death Required" description="Knockout tiebreaker needs resolution">
            <div className="p-4">
              <div className="flex items-center gap-2 text-brand-800 mb-2">
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
                <span className="font-bold">Sudden Death Required</span>
              </div >
              <p className="text-sm text-brand-700">
                Knockout match is tied after {match.round_format} rounds. Enter mini-game scores first.
                If mini-game is also tied, a sudden-death round will be required.
              </p>
            </div >
          </Card>
        )}
      </div >
    </>
  )
}