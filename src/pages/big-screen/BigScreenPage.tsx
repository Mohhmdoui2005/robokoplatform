/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { useRealtime } from '../../hooks/useRealtime'
import { ConnectionStatus } from '../../components/ui/ConnectionStatus'
import { WarningIcon } from '../../components/ui/icons'
import {
  fetchDohyosData,
  fetchPhase1Standings,
  fetchAllGroups,
  fetchRunnersUp,
  fetchKnockoutBracket,
  type DohyoMatch,
  type BigScreenPhase1Standing,
  type BigScreenGroupTable,
  type BigScreenRunnerUp,
  type BigScreenKnockoutBracket,
} from '../../data/bigScreen'

type ViewType = 'dohyos' | 'phase1' | 'groups' | 'runnersUp' | 'knockout'

const VIEW_DURATION = 12000 // 12 seconds per view
const MANUAL_HOLD = 60000 // a manual pick stays put for a minute

const viewLabels: Record<ViewType, string> = {
  dohyos: 'LIVE DOHYOS',
  phase1: 'PHASE 1 STANDINGS',
  groups: 'GROUP TABLES',
  runnersUp: 'RUNNERS-UP',
  knockout: 'KNOCKOUT BRACKET',
}

const viewOrder: ViewType[] = ['dohyos', 'phase1', 'groups', 'runnersUp', 'knockout']

function levelLabel(level: number | null): string {
  if (!level) return '—'
  if (level === 1) return 'SHOGUN'
  if (level === 2) return 'SAMURAI'
  return 'ASHIGARU'
}

function levelClass(level: number | null): string {
  if (!level) return 'bg-ink-200 text-ink-700'
  if (level === 1) return 'bg-gold-400 text-ink-900'
  if (level === 2) return 'bg-brand-100 text-brand-800'
  return 'bg-ink-800 text-cream-50'
}

export function BigScreenPage() {
  const [viewData, setViewData] = useState<{
    dohyos?: DohyoMatch[]
    phase1?: Awaited<ReturnType<typeof fetchPhase1Standings>>
    groups?: BigScreenGroupTable[]
    runnersUp?: BigScreenRunnerUp[]
    knockout?: BigScreenKnockoutBracket
  }>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [currentView, setCurrentView] = useState<ViewType>('dohyos')
  const [viewIndex, setViewIndex] = useState(0)
  const [lastUpdate, setLastUpdate] = useState<number>(0)
  const [paused, setPaused] = useState(false)
  const [interacting, setInteracting] = useState(false)

  const rotationRef = useRef<number | null>(null)
  const manualUntilRef = useRef(0)

  // Stable tables list (only created once)
  const tables = useMemo(
    () => [
      { table: 'matches' },
      { table: 'match_rounds' },
      { table: 'mini_game_scores' },
      { table: 'warnings' },
      { table: 'knockout_slots' },
      { table: 'knockout_brackets' },
    ],
    []
  )

  // Keep the latest active view in a ref so realtime reloads stay current
  // without re-creating the subscription.
  const currentViewRef = useRef<ViewType>('dohyos')
  currentViewRef.current = currentView

  // Load data for a specific view
  const loadView = useCallback(async (view: ViewType) => {
    try {
      let data: any
      switch (view) {
        case 'dohyos':
          data = await fetchDohyosData()
          break
        case 'phase1':
          data = await fetchPhase1Standings()
          break
        case 'groups':
          data = await fetchAllGroups()
          break
        case 'runnersUp':
          data = await fetchRunnersUp()
          break
        case 'knockout':
          data = await fetchKnockoutBracket()
          break
      }
      setViewData((prev) => ({ ...prev, [view]: data }))
      setLastUpdate(Date.now())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to load ${view}`)
    }
  }, [])

  // Load the view currently on screen plus the next one (preload), nothing else.
  const loadCurrentAndNext = useCallback(async () => {
    const view = currentViewRef.current
    const idx = viewOrder.indexOf(view)
    const next = viewOrder[(idx + 1) % viewOrder.length]
    await Promise.all([loadView(view), loadView(next)])
  }, [loadView])

  // Realtime: triggers reload of the current + next view only.
  const { status, pollCount } = useRealtime({
    channelName: 'big-screen-live',
    tables,
    onChange: loadCurrentAndNext,
    pollingInterval: 15000,
    debug: false,
  })

  // Auto-rotate views. Stops while paused, while someone is reading the
  // controls, and for a minute after a manual pick (WCAG 2.2.2).
  useEffect(() => {
    if (paused || interacting) return
    rotationRef.current = window.setInterval(() => {
      if (Date.now() < manualUntilRef.current) return
      setViewIndex((prev) => (prev + 1) % viewOrder.length)
    }, VIEW_DURATION)
    return () => {
      if (rotationRef.current) clearInterval(rotationRef.current)
    }
  }, [paused, interacting])

  useEffect(() => {
    setCurrentView(viewOrder[viewIndex])
  }, [viewIndex])

  // Load current + next view whenever the visible view changes (also initial mount).
  useEffect(() => {
    let cancelled = false
    loadCurrentAndNext().finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [currentView, loadCurrentAndNext])

  function selectView(index: number) {
    manualUntilRef.current = Date.now() + MANUAL_HOLD
    setViewIndex(index)
  }

  if (loading) {
    return (
      <main className="screen-surface flex min-h-dvh items-center justify-center bg-ink-950 text-cream-50">
        <div className="text-center">
          <div className="mb-4 font-display text-4xl uppercase tracking-tight">
            Roboko
          </div>
          <div className="text-xl text-cream-300">Loading live board…</div>
          <div className="mx-auto mt-6 h-32 w-32 animate-spin rounded-full border-4 border-brand-600 border-t-transparent motion-reduce:animate-none" />
        </div>
      </main>
    )
  }

  if (error && !viewData[currentView]) {
    return (
      <main className="screen-surface flex min-h-dvh items-center justify-center bg-ink-950 text-cream-50">
        <div className="px-8 text-center">
          <div className="mb-4 font-display text-4xl uppercase tracking-tight text-brand-300">
            Error
          </div>
          <div className="mb-6 text-xl text-cream-300">{error}</div>
          <button
            onClick={() => window.location.reload()}
            className="min-h-11 rounded-lg bg-brand-600 px-8 py-4 font-bold uppercase tracking-wide text-cream-50 transition-colors hover:bg-brand-500"
          >
            Retry
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="screen-surface flex min-h-dvh flex-col bg-ink-950 text-cream-50">
      {/* One wash, from the palette rather than a hard-coded rgba. */}
      <div
        className="pointer-events-none fixed inset-0 opacity-40"
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_20%_80%,var(--wash-brand),transparent_55%),radial-gradient(ellipse_at_80%_20%,var(--wash-gold),transparent_50%)]" />
      </div>

      {/* Top bar - always visible */}
      <header className="relative z-10 shrink-0 border-b border-gold-400/30 bg-ink-950/80 backdrop-blur-sm">
        <div className="mx-auto max-w-[1920px] px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              <span className="text-xs font-semibold tracking-[0.16em] text-gold-300">
                IEEE ENP SB · 2026
              </span>
              <h1 className="font-display text-3xl uppercase leading-none tracking-tight sm:text-4xl">
                Roboko
              </h1>
            </div>
            <div className="flex items-center gap-4 text-sm font-bold tracking-wide">
              <ConnectionStatus status={status} pollCount={pollCount} />
              <span className="hidden text-cream-300/60 sm:inline">
                View: {viewLabels[currentView]}
              </span>
              <span className="font-mono text-gold-400" aria-live="polite">
                {new Date(lastUpdate || Date.now()).toLocaleTimeString()}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* View indicator pills + the pause control WCAG asks for */}
      <nav
        className="relative z-10 shrink-0 border-b border-gold-400/20 bg-ink-900/60 px-4 py-2 backdrop-blur-sm sm:px-6"
        onMouseEnter={() => setInteracting(true)}
        onMouseLeave={() => setInteracting(false)}
        onFocus={() => setInteracting(true)}
        onBlur={() => setInteracting(false)}
      >
        <div className="mx-auto flex max-w-[1920px] flex-wrap items-center gap-2">
          <div
            className="flex flex-wrap gap-2"
            role="tablist"
            aria-label="Live board views"
          >
            {viewOrder.map((view, i) => (
              <button
                key={view}
                type="button"
                role="tab"
                aria-selected={i === viewIndex}
                aria-label={viewLabels[view]}
                onClick={() => selectView(i)}
                className={`min-h-9 rounded-full px-4 py-1.5 text-xs font-bold uppercase tracking-wide transition-colors ${
                  i === viewIndex
                    ? 'bg-gold-400 text-ink-900'
                    : 'bg-ink-800 text-cream-300/60 hover:bg-ink-700 hover:text-cream-50'
                }`}
              >
                {viewLabels[view]}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            aria-pressed={paused}
            className="ml-auto min-h-9 rounded-full border border-gold-400/40 px-4 py-1.5 text-xs font-bold uppercase tracking-wide text-gold-300 transition-colors hover:bg-gold-400/10"
          >
            {paused ? 'Resume rotation' : 'Pause rotation'}
          </button>
        </div>
      </nav>

      {/* Content owns the remaining height and scrolls its own overflow. */}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col p-4 sm:p-6">
        <div
          className="flex min-h-0 flex-1 flex-col"
          role="tabpanel"
          aria-label={viewLabels[currentView]}
        >
          {currentView === 'dohyos' && viewData.dohyos && (
            <DohyosView dohyos={viewData.dohyos} />
          )}
          {currentView === 'phase1' && viewData.phase1 && (
            <Phase1View standings={viewData.phase1} />
          )}
          {currentView === 'groups' && viewData.groups && (
            <GroupsView groups={viewData.groups} />
          )}
          {currentView === 'runnersUp' && viewData.runnersUp && (
            <RunnersUpView runnersUp={viewData.runnersUp} />
          )}
          {currentView === 'knockout' && viewData.knockout && (
            <KnockoutView bracket={viewData.knockout} />
          )}
        </div>
      </div>

      {/* Footer */}
      <footer className="relative z-10 shrink-0 border-t border-gold-400/30 bg-ink-950/80 px-4 py-3 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-[1920px] flex-wrap items-center justify-between gap-3 text-xs font-semibold tracking-wide text-cream-300/60">
          <span>Levels: Shogun · Samurai · Ashigaru</span>
          <span className="flex items-center gap-2">
            Auto-rotate: {VIEW_DURATION / 1000}s per view
            <span
              className={`h-2 w-2 rounded-full ${
                paused ? 'bg-ink-400' : 'bg-gold-400'
              }`}
            />
            {paused ? 'Paused' : 'Running'}
          </span>
          <span>Public screen · No login required</span>
        </div>
      </footer>
    </main>
  )
}

/* ============ VIEW COMPONENTS ============ */

function DohyosView({ dohyos }: { dohyos: DohyoMatch[] }) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto sm:grid-cols-2 md:grid-cols-3">
      {dohyos.map((dohyo, index) => (
        <DohyoCard key={dohyo.id || index} dohyo={dohyo} />
      ))}
    </div>
  )
}

function DohyoCard({ dohyo }: { dohyo: DohyoMatch }) {
  const isEmpty = !dohyo.id
  const isActive = ['called', 'in_progress'].includes(dohyo.status)

  return (
    <div
      className={`relative flex min-h-[18rem] flex-col overflow-hidden rounded-xl border-2 transition-colors ${
        isEmpty
          ? 'border-ink-700 bg-ink-900/50'
          : isActive
            ? 'border-brand-500 bg-brand-900/30'
            : 'border-gold-400/40 bg-ink-900/40'
      }`}
    >
      {/* Dohyo header */}
      <div className="flex items-center justify-between border-b border-gold-400/20 bg-gold-400/10 p-4">
        <div className="flex items-center gap-3">
          <span className="font-display text-2xl text-gold-400">
            Dohyo {dohyo.arenaNumber}
          </span>
          {dohyo.arenaName && (
            <span className="rounded bg-ink-800 px-2 py-0.5 text-sm text-cream-300/60">
              {dohyo.arenaName}
            </span>
          )}
        </div>
        {!isEmpty && <StatusBadgeLarge status={dohyo.status} />}
      </div>

      {/* Match content */}
      <div className="flex flex-1 flex-col justify-between p-5">
        {!isEmpty ? (
          <>
            {/* Current match */}
            <div className="mb-6">
              <div className="mb-4 flex items-center justify-center gap-4 sm:gap-6">
                <div className="min-w-0 flex-1 text-center">
                  <p className="truncate font-display text-2xl uppercase tracking-tight text-cream-50 sm:text-3xl">
                    {dohyo.teamAName}
                  </p>
                  <p className="mt-1 text-xs font-bold tracking-wide text-cream-300/60">
                    TEAM A
                  </p>
                </div>
                <div className="flex flex-shrink-0 flex-col items-center gap-2">
                  <div className="font-display text-5xl text-gold-400 tabular-nums">
                    {dohyo.currentRoundScores.teamA}
                  </div>
                  <div className="font-display text-5xl text-gold-400 tabular-nums">
                    {dohyo.currentRoundScores.teamB}
                  </div>
                  <span className="text-xs font-bold tracking-wide text-cream-300/60">
                    ROUNDS
                  </span>
                </div>
                <div className="min-w-0 flex-1 text-center">
                  <p className="truncate font-display text-2xl uppercase tracking-tight text-cream-50 sm:text-3xl">
                    {dohyo.teamBName}
                  </p>
                  <p className="mt-1 text-xs font-bold tracking-wide text-cream-300/60">
                    TEAM B
                  </p>
                </div>
              </div>

              {/* Round indicators */}
              {dohyo.rounds.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2">
                  {dohyo.rounds.slice(0, 5).map((round, i) => (
                    <RoundIndicator key={i} round={round} isTeamA={true} />
                  ))}
                </div>
              )}

              {/* Mini-game */}
              {dohyo.miniGameScores.length > 0 && (
                <div className="mt-4 flex justify-center gap-4 text-sm">
                  {dohyo.miniGameScores.map((score, i) => (
                    <span
                      key={i}
                      className="font-mono text-lg font-bold text-brand-300"
                    >
                      MG: {score.points >= 0 ? '+' : ''}
                      {score.points}
                    </span>
                  ))}
                </div>
              )}

              {/* Special outcome */}
              {dohyo.specialOutcome && (
                <div className="mt-4 rounded-lg border border-brand-500/30 bg-brand-900/30 p-3 text-center text-lg font-semibold text-brand-300">
                  {dohyo.specialOutcome === 'no_show'
                    ? 'NO-SHOW — 3 pts to opponent'
                    : dohyo.specialOutcome === 'both_lose'
                      ? 'BOTH LOSE — 0 pts each'
                      : 'DISQUALIFICATION'}
                </div>
              )}
            </div>

            {/* Next up */}
            {dohyo.nextMatch && (
              <div className="border-t border-gold-400/20 pt-4">
                <p className="mb-2 text-xs font-bold tracking-wide text-gold-300">
                  NEXT UP
                </p>
                <p className="text-center font-display text-xl uppercase tracking-tight text-cream-300">
                  {dohyo.nextMatch.teamAName} vs {dohyo.nextMatch.teamBName}
                </p>
                <p className="mt-1 text-center text-xs text-cream-300/60">
                  Slot {dohyo.nextMatch.matchOrder}
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <p className="text-2xl font-bold text-ink-400">AWAITING MATCHES</p>
          </div>
        )}
      </div>

      {/* Slot number */}
      {!isEmpty && (
        <div className="absolute bottom-3 right-3 text-xs font-bold text-gold-400/50">
          Slot {dohyo.matchOrder}
        </div>
      )}
    </div>
  )
}

function RoundIndicator({
  round,
  isTeamA,
}: {
  round: { outcome: string; isSuddenDeath: boolean }
  isTeamA: boolean
}) {
  const isDraw = round.outcome === 'draw'
  const isWin =
    (round.outcome === 'win_a' && isTeamA) ||
    (round.outcome === 'win_b' && !isTeamA)

  return (
    <div
      className={`flex h-10 w-10 items-center justify-center rounded-lg font-display text-xl ${
        round.isSuddenDeath
          ? 'bg-brand-500 text-cream-50 ring-2 ring-gold-300'
          : isDraw
            ? 'bg-ink-700 text-cream-300'
            : isWin
              ? 'bg-gold-400 text-ink-900'
              : 'bg-brand-500 text-cream-50'
      }`}
      title={round.isSuddenDeath ? 'Sudden Death' : round.outcome}
    >
      {round.isSuddenDeath ? 'SD' : isDraw ? 'D' : isWin ? 'W' : 'L'}
    </div>
  )
}

function StatusBadgeLarge({ status }: { status: string }) {
  const config: Record<string, { label: string; className: string }> = {
    scheduled: { label: 'SCHEDULED', className: 'bg-ink-700 text-cream-300' },
    called: { label: 'CALLED', className: 'bg-gold-400 text-ink-900' },
    in_progress: { label: 'LIVE', className: 'bg-brand-500 text-cream-50' },
    finished: { label: 'FINISHED', className: 'bg-ink-600 text-cream-100' },
  }

  const c = config[status] || {
    label: status.toUpperCase(),
    className: 'bg-ink-600 text-cream-300',
  }

  return (
    <span
      className={`${c.className} rounded-full px-3 py-1 text-xs font-bold tracking-wide`}
    >
      {c.label}
    </span>
  )
}

/* ============ PHASE 1 STANDINGS ============ */

function Phase1View({
  standings,
}: {
  standings: {
    standings: BigScreenPhase1Standing[]
    cutoff: number
    totalTeams: number
  }
}) {
  const { standings: rows, cutoff, totalTeams } = standings

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-gold-400/30 pb-4">
        <h2 className="font-display text-2xl uppercase tracking-tight text-gold-400 sm:text-3xl">
          Phase 1 Standings
        </h2>
        <div className="flex items-center gap-4 text-sm font-bold">
          <span className="rounded-full bg-ink-800 px-3 py-1 text-gold-400">
            Top {cutoff} qualify
          </span>
          <span className="rounded-full bg-ink-800 px-3 py-1 text-cream-300/60">
            {totalTeams} teams
          </span>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-2">
        <table className="w-full text-left">
          <caption className="sr-only">
            Phase 1 standings, ranked by points, mini-game points, then warnings
          </caption>
          <thead>
            <tr className="border-b-2 border-gold-400/40">
              <th scope="col" className="w-16 pb-3 font-display text-xl uppercase tracking-tight text-gold-400">#</th>
              <th scope="col" className="pb-3 font-display text-xl uppercase tracking-tight text-gold-400">TEAM</th>
              <th scope="col" className="w-32 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">LEVEL</th>
              <th scope="col" className="w-24 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">PTS</th>
              <th scope="col" className="w-32 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">MINI-GAME</th>
              <th scope="col" className="w-24 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">WARN</th>
              <th scope="col" className="w-24 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">PLAYED</th>
              <th scope="col" className="w-32 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">QUAL</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gold-400/10">
            {rows.map((row) => {
              const isCutoff = row.rank !== null && row.rank === cutoff
              const isQualified = row.qualifies
              return (
                <tr
                  key={row.teamId}
                  className={`transition-colors ${
                    isCutoff
                      ? 'bg-brand-900/40'
                      : isQualified
                        ? 'bg-gold-400/10'
                        : ''
                  }`}
                >
                  <td className="py-3 font-display text-2xl tabular-nums text-gold-400">
                    {row.rank ?? '—'}
                  </td>
                  <td className="truncate pr-4 py-3 font-display text-xl uppercase tracking-tight text-cream-50">
                    {row.teamName}
                  </td>
                  <td className="py-3 text-center">
                    <span
                      className={`inline-flex w-24 items-center justify-center rounded-lg px-2 py-1 text-sm font-bold uppercase tracking-wide ${levelClass(row.level)}`}
                    >
                      {levelLabel(row.level)}
                    </span>
                  </td>
                  <td className="py-3 text-center font-display text-2xl tabular-nums text-cream-50">
                    {row.points}
                  </td>
                  <td className="py-3 text-center font-display text-xl tabular-nums text-brand-300">
                    {row.miniGamePoints >= 0 ? '+' : ''}
                    {row.miniGamePoints}
                  </td>
                  <td className="py-3 text-center font-display text-xl tabular-nums text-brand-300/80">
                    {row.warnings}
                  </td>
                  <td className="py-3 text-center font-display text-xl tabular-nums text-cream-300/60">
                    {row.matchesPlayed}
                  </td>
                  <td className="py-3 text-center">
                    <span
                      className={`inline-flex w-24 items-center justify-center rounded-lg px-2 py-1 text-sm font-bold uppercase tracking-wide ${
                        isQualified
                          ? 'bg-gold-400 text-ink-900'
                          : 'bg-ink-700 text-cream-300/60'
                      }`}
                    >
                      {isQualified
                        ? 'QUALIFIED'
                        : row.rank !== null && row.rank <= cutoff
                          ? 'ON TRACK'
                          : 'ELIMINATED'}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {rows.some((r) => r.unresolvedTie) && (
        <div className="mt-4 rounded-lg border border-brand-500/30 bg-brand-900/30 p-4">
          <p className="flex items-center gap-2 text-lg font-bold text-brand-300">
            <WarningIcon className="h-5 w-5 shrink-0" />
            Unresolved tie — playoff required
          </p>
        </div>
      )}
    </div>
  )
}

/* ============ GROUP TABLES ============ */

function GroupsView({ groups }: { groups: BigScreenGroupTable[] }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <h2 className="mb-4 font-display text-2xl uppercase tracking-tight text-gold-400 sm:text-3xl">
        Group Tables
      </h2>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto md:grid-cols-2 lg:grid-cols-3">
        {groups.map((group) => (
          <GroupTableCard key={group.groupId} group={group} />
        ))}
      </div>
    </div>
  )
}

function GroupTableCard({ group }: { group: BigScreenGroupTable }) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border-2 border-gold-400/30 bg-ink-900/40">
      <div className="border-b border-gold-400/30 bg-gold-400/10 px-4 py-3">
        <h3 className="font-display text-2xl uppercase tracking-tight text-gold-400">
          Group {group.groupLabel}
        </h3>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <table className="w-full text-left">
          <caption className="sr-only">Group {group.groupLabel} table</caption>
          <thead>
            <tr className="border-b border-gold-400/20">
              <th scope="col" className="w-12 pb-2 font-display text-lg text-gold-400">#</th>
              <th scope="col" className="pb-2 font-display text-lg text-gold-400">TEAM</th>
              <th scope="col" className="w-24 pb-2 text-center font-display text-lg text-gold-400">LEVEL</th>
              <th scope="col" className="w-16 pb-2 text-center font-display text-lg text-gold-400">PTS</th>
              <th scope="col" className="w-24 pb-2 text-center font-display text-lg text-gold-400">MG</th>
              <th scope="col" className="w-16 pb-2 text-center font-display text-lg text-gold-400">WARN</th>
              <th scope="col" className="w-32 pb-2 text-center font-display text-lg text-gold-400">QUAL</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gold-400/10">
            {group.teams.map((team) => (
              <tr
                key={team.teamId}
                className={team.qualifies ? 'bg-gold-400/10' : ''}
              >
                <td className="py-2 font-display text-xl tabular-nums text-gold-400">
                  {team.rank ?? '—'}
                </td>
                <td className="truncate pr-2 py-2 font-display text-base uppercase tracking-tight text-cream-50">
                  {team.teamName}
                </td>
                <td className="py-2 text-center">
                  <span
                    className={`inline-flex w-16 items-center justify-center rounded-lg px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide ${levelClass(team.level)}`}
                  >
                    {levelLabel(team.level)}
                  </span>
                </td>
                <td className="py-2 text-center font-display text-lg tabular-nums text-cream-50">
                  {team.points}
                </td>
                <td className="py-2 text-center font-display text-base tabular-nums text-brand-300">
                  {team.miniGamePoints >= 0 ? '+' : ''}
                  {team.miniGamePoints}
                </td>
                <td className="py-2 text-center font-display text-base tabular-nums text-brand-300/80">
                  {team.warnings}
                </td>
                <td className="py-2 text-center">
                  <span
                    className={`inline-flex w-20 items-center justify-center rounded-lg px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide ${
                      team.qualifies
                        ? 'bg-gold-400 text-ink-900'
                        : 'bg-ink-700 text-cream-300/60'
                    }`}
                  >
                    {team.qualifies ? 'IN' : team.rank === 2 ? '2ND' : 'OUT'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ============ RUNNERS-UP TABLE ============ */

function RunnersUpView({ runnersUp }: { runnersUp: BigScreenRunnerUp[] }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-gold-400/30 pb-4">
        <h2 className="font-display text-2xl uppercase tracking-tight text-gold-400 sm:text-3xl">
          Runners-Up Table
        </h2>
        <span className="rounded-full bg-ink-800 px-3 py-1 text-sm font-bold text-gold-400">
          Top 3 qualify
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <table className="w-full text-left">
          <caption className="sr-only">
            Runners-up table — best second-placed team from each group
          </caption>
          <thead>
            <tr className="border-b-2 border-gold-400/40">
              <th scope="col" className="w-16 pb-3 font-display text-xl uppercase tracking-tight text-gold-400">#</th>
              <th scope="col" className="pb-3 font-display text-xl uppercase tracking-tight text-gold-400">TEAM</th>
              <th scope="col" className="w-28 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">GROUP</th>
              <th scope="col" className="w-24 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">LEVEL</th>
              <th scope="col" className="w-24 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">PTS</th>
              <th scope="col" className="w-32 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">MINI-GAME</th>
              <th scope="col" className="w-24 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">WARN</th>
              <th scope="col" className="w-32 pb-3 text-center font-display text-xl uppercase tracking-tight text-gold-400">STATUS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gold-400/10">
            {runnersUp.map((runner, i) => (
              <tr
                key={runner.teamId}
                className={i < 3 ? 'bg-gold-400/10' : ''}
              >
                <td className="py-3 font-display text-2xl tabular-nums text-gold-400">
                  {i + 1}
                </td>
                <td className="py-3 font-display text-xl uppercase tracking-tight text-cream-50">
                  {runner.teamName}
                </td>
                <td className="py-3 text-center font-display text-xl text-gold-400">
                  Group {runner.groupLabel}
                </td>
                <td className="py-3 text-center">
                  <span
                    className={`inline-flex w-20 items-center justify-center rounded-lg px-2 py-1 text-sm font-bold uppercase tracking-wide ${levelClass(runner.level)}`}
                  >
                    {levelLabel(runner.level)}
                  </span>
                </td>
                <td className="py-3 text-center font-display text-2xl tabular-nums text-cream-50">
                  {runner.points}
                </td>
                <td className="py-3 text-center font-display text-xl tabular-nums text-brand-300">
                  {runner.miniGamePoints >= 0 ? '+' : ''}
                  {runner.miniGamePoints}
                </td>
                <td className="py-3 text-center font-display text-xl tabular-nums text-brand-300/80">
                  {runner.warnings}
                </td>
                <td className="py-3 text-center">
                  <span
                    className={`inline-flex w-24 items-center justify-center rounded-lg px-2 py-1 text-sm font-bold uppercase tracking-wide ${
                      runner.qualifies
                        ? 'bg-gold-400 text-ink-900'
                        : 'bg-ink-700 text-cream-300/60'
                    }`}
                  >
                    {runner.qualifies
                      ? 'QUALIFIED'
                      : i === 3
                        ? '1ST OUT'
                        : 'ELIMINATED'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 rounded-lg border border-gold-400/20 bg-ink-800/50 p-4 text-center">
        <p className="text-sm text-cream-300/80">
          Tiebreakers: 1. Points · 2. Mini-game pts · 3. Fewer warnings
        </p>
      </div>
    </div>
  )
}

/* ============ KNOCKOUT BRACKET ============ */

function KnockoutView({ bracket }: { bracket: BigScreenKnockoutBracket }) {
  if (!bracket) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="text-center">
          <p className="mb-4 font-display text-3xl text-gold-400">
            Knockout Bracket
          </p>
          <p className="text-xl text-cream-300/60">Bracket not created yet</p>
        </div>
      </div>
    )
  }

  const rounds = [
    { title: 'QUARTER-FINALS', matches: ['QF1', 'QF2', 'QF3', 'QF4'] },
    { title: 'SEMI-FINALS', matches: ['SF1', 'SF2'] },
    { title: 'FINAL', matches: ['F'] },
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-gold-400/30 pb-4">
        <h2 className="font-display text-2xl uppercase tracking-tight text-gold-400 sm:text-3xl">
          Knockout Bracket
        </h2>
        <div className="flex items-center gap-4">
          {bracket.locked && (
            <span className="rounded-full bg-gold-400 px-3 py-1 text-sm font-bold text-ink-900">
              LOCKED
            </span>
          )}
          {bracket.championTeamId && (
            <span className="rounded-full bg-gold-400/20 px-3 py-1 text-sm font-bold text-gold-300">
              CHAMPION: {bracket.championTeamId.slice(0, 8)}…
            </span>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2">
        <div className="flex min-w-max gap-8">
          {rounds.map((round) => (
            <BracketRoundCard
              key={round.title}
              title={round.title}
              matchIds={round.matches}
              bracket={bracket!}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function BracketRoundCard({
  title,
  matchIds,
  bracket,
}: {
  title: string
  matchIds: string[]
  bracket: NonNullable<BigScreenKnockoutBracket>
}) {
  return (
    <div className="flex min-w-[320px] flex-col items-center gap-4">
      <h3 className="rounded-lg border border-gold-400/30 bg-ink-900/50 px-3 py-1 font-display text-lg uppercase tracking-tight text-gold-400">
        {title}
      </h3>
      <div className="flex flex-col gap-6">
        {matchIds.map((matchId) => {
          const match = bracket.matches[matchId as keyof typeof bracket.matches]
          if (!match) return null
          return <KnockoutMatchCardLarge key={matchId} match={match} />
        })}
      </div>
    </div>
  )
}

function KnockoutMatchCardLarge({
  match,
}: {
  match: {
    id: string
    teamAId: string | null
    teamBId: string | null
    status: string
    format: number
    result: any
    waitingOn: string[]
  }
}) {
  const isFinished = match.status === 'finished'
  const winner = match.result?.winnerTeamId
  const teamA = match.teamAId?.slice(0, 8) ?? 'TBD'
  const teamB = match.teamBId?.slice(0, 8) ?? 'TBD'

  return (
    <div
      className={`flex w-full flex-col items-center gap-3 rounded-xl border-2 p-4 ${
        isFinished
          ? 'border-gold-400/40 bg-gold-400/10'
          : 'border-gold-400/30 bg-ink-900/40'
      }`}
    >
      <div className="flex w-full items-center justify-between">
        <span className="text-xs font-bold tracking-wide text-gold-400">
          {match.id} ({match.format}R)
        </span>
        <StatusBadgeLarge status={match.status} />
      </div>

      <div className="flex w-full items-center justify-between gap-4">
        <div className="min-w-0 flex-1 pr-4 text-right">
          <p
            className={`truncate font-display text-xl uppercase tracking-tight ${winner === match.teamAId ? 'text-gold-300' : 'text-cream-50'}`}
          >
            {teamA}
            {winner === match.teamAId && (
              <>
                <span className="sr-only"> (winner)</span>
                <span
                  aria-hidden="true"
                  className="ml-2 inline-block h-2 w-2 rotate-45 bg-gold-400 align-middle"
                />
              </>
            )}
          </p>
        </div>
        <div className="flex min-w-[100px] flex-col items-center gap-1 text-center">
          {match.result && (
            <>
              <span className="font-display text-2xl tabular-nums text-gold-400">
                {match.result.roundsA} – {match.result.roundsB}
              </span>
              {match.result.requiresMiniGame && (
                <span className="font-display text-base tabular-nums text-brand-300">
                  MG: {match.result.miniGamePointsA}–{match.result.miniGamePointsB}
                </span>
              )}
              {match.result.requiresSuddenDeath && (
                <span className="rounded bg-brand-500 px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-cream-50">
                  Sudden Death
                </span>
              )}
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 pl-4 text-left">
          <p
            className={`truncate font-display text-xl uppercase tracking-tight ${winner === match.teamBId ? 'text-gold-300' : 'text-cream-50'}`}
          >
            {teamB}
            {winner === match.teamBId && (
              <>
                <span className="sr-only"> (winner)</span>
                <span
                  aria-hidden="true"
                  className="ml-2 inline-block h-2 w-2 rotate-45 bg-gold-400 align-middle"
                />
              </>
            )}
          </p>
        </div>
      </div>

      {match.waitingOn.length > 0 && (
        <p className="text-center text-xs text-cream-300/50">
          Waiting: {match.waitingOn.join(', ')}
        </p>
      )}
    </div>
  )
}
