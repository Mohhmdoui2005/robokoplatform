/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import {
  createKnockoutBracket,
  fetchKnockoutAudit,
  fetchKnockoutState,
  lockKnockoutBracket,
  setKnockoutSlot,
  type KnockoutAuditRow,
  type KnockoutState,
} from '../../data/knockout'
import { describeMatchError } from '../../lib/matchErrors'
import {
  QUARTER_FINAL_SLOTS,
  QUARTER_FINAL_SLOT_MATCH,
  QUARTER_FINAL_SLOT_SIDE,
  type KnockoutDecisionReason,
  type KnockoutMatchId,
  type QuarterFinalSlot,
  type ResolvedKnockoutMatch,
} from '../../lib/knockout'

const MATCH_LABELS: Record<KnockoutMatchId, string> = {
  QF1: 'Quarter-final 1',
  QF2: 'Quarter-final 2',
  QF3: 'Quarter-final 3',
  QF4: 'Quarter-final 4',
  SF1: 'Semi-final 1',
  SF2: 'Semi-final 2',
  F: 'Final',
}

const REASON_LABELS: Record<KnockoutDecisionReason, string> = {
  rounds: 'Decided on rounds',
  mini_game: 'Decided on mini-game',
  sudden_death: 'Decided on sudden death',
  no_show: 'No-show',
  disqualification: 'Disqualification',
}

function reasonTone(reason: KnockoutDecisionReason): BadgeTone {
  if (reason === 'mini_game') return 'gold'
  if (reason === 'sudden_death') return 'red'
  if (reason === 'no_show' || reason === 'disqualification') return 'softRed'
  return 'neutral'
}

function slotFor(matchId: KnockoutMatchId, side: 'a' | 'b'): QuarterFinalSlot {
  return QUARTER_FINAL_SLOTS.find(
    (slot) =>
      QUARTER_FINAL_SLOT_MATCH[slot] === matchId &&
      QUARTER_FINAL_SLOT_SIDE[slot] === side,
  ) as QuarterFinalSlot
}

const QUARTER_FINAL_PAIRS = (['QF1', 'QF2', 'QF3', 'QF4'] as const).map(
  (matchId) => ({
    matchId,
    slotA: slotFor(matchId, 'a'),
    slotB: slotFor(matchId, 'b'),
  }),
)

function MatchCard({
  match,
  teamName,
}: {
  match: ResolvedKnockoutMatch
  teamName: (teamId: string) => string
}) {
  const result = match.result
  const waiting = match.waitingOn.length > 0

  return (
    <div className="rounded-lg border border-cream-300 bg-cream-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wide text-ink-500">
          {MATCH_LABELS[match.id]}
        </span>
        <div className="flex flex-wrap gap-1">
          {result?.reason && (
            <Badge tone={reasonTone(result.reason)}>
              {REASON_LABELS[result.reason]}
            </Badge>
          )}
          {!result?.decided && !waiting && (
            <Badge tone="neutral">No result</Badge>
          )}
        </div>
      </div>

      <div className="mt-2 space-y-1 text-sm font-semibold text-ink-900">
        <p>
          {match.teamAId ? (
            teamName(match.teamAId)
          ) : (
            <span className="font-normal text-ink-500">Empty slot</span>
          )}
        </p>
        <p className="text-xs font-normal uppercase tracking-wide text-ink-400">
          vs
        </p>
        <p>
          {match.teamBId ? (
            teamName(match.teamBId)
          ) : (
            <span className="font-normal text-ink-500">Empty slot</span>
          )}
        </p>
      </div>

      {waiting && (
        <p className="mt-2 text-xs font-medium text-ink-500">
          Waiting for the winner of {match.waitingOn.map((id) => MATCH_LABELS[id]).join(' and ')}.
        </p>
      )}

      {result && (
        <div className="mt-2 space-y-1 text-xs text-ink-600">
          <p className="tabular-nums">
            Rounds {result.roundsA}–{result.roundsB}
            {result.requiresMiniGame && (
              <> · Mini-game {result.miniGamePointsA}–{result.miniGamePointsB}</>
            )}
            {result.suddenDeathRoundNumber !== null && (
              <> · Sudden death round {result.suddenDeathRoundNumber}</>
            )}
          </p>
          {result.decided && result.winnerTeamId && (
            <p className="font-semibold text-ink-900">
              Winner: {teamName(result.winnerTeamId)}
            </p>
          )}
          {result.rejection && !result.decided && (
            <p className="text-brand-700">{result.rejection}</p>
          )}
        </div>
      )}
    </div>
  )
}

function roundMatches(
  state: KnockoutState,
  ids: KnockoutMatchId[],
): ResolvedKnockoutMatch[] {
  return ids.map((id) => state.resolved.matches[id])
}

export function KnockoutPage() {
  const [state, setState] = useState<KnockoutState | null>(null)
  const [audit, setAudit] = useState<KnockoutAuditRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [lockOpen, setLockOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextState, nextAudit] = await Promise.all([
        fetchKnockoutState(),
        fetchKnockoutAudit(),
      ])
      setState(nextState)
      setAudit(nextAudit)
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const teamName = useMemo(() => {
    const names = new Map((state?.teams ?? []).map((team) => [team.id, team.name]))
    return (teamId: string) => names.get(teamId) ?? teamId
  }, [state])

  const assignedTeams = QUARTER_FINAL_SLOTS.map(
    (slot) => state?.slots[slot] ?? null,
  ).filter((teamId): teamId is string => Boolean(teamId))

  const canLock =
    assignedTeams.length === 8 && new Set(assignedTeams).size === 8

  async function doCreateBracket() {
    setBusy('create')
    setError(null)
    try {
      const result = await createKnockoutBracket()
      setNotice(result.message)
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function doSetSlot(slot: QuarterFinalSlot, teamId: string | null) {
    setBusy(slot)
    setError(null)
    try {
      const result = await setKnockoutSlot(slot, teamId)
      setNotice(result.message)
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function doLockBracket() {
    setBusy('lock')
    setError(null)
    try {
      const result = await lockKnockoutBracket()
      setNotice(result.message)
      setLockOpen(false)
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  const optionsFor = (slot: QuarterFinalSlot) => {
    const usedElsewhere = new Set(
      QUARTER_FINAL_SLOTS.filter((other) => other !== slot)
        .map((other) => state?.slots[other] ?? null)
        .filter((teamId): teamId is string => Boolean(teamId)),
    )

    return (state?.teams ?? []).filter(
      (team) => team.id === state?.slots[slot] || !usedElsewhere.has(team.id),
    )
  }

  return (
    <>
      <PageHeader
        title="Knockout"
        description="Place the eight quarter-finalists by hand. Semi-finals and the final fill in from the winners. Lock the bracket when the draw is final."
      />

      {notice && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800"
        >
          {notice}
        </p>
      )}

      {loading && <LoadingState label="Loading knockout bracket…" className="py-12" />}

      {!loading && error && (
        <ErrorState
          title="Knockout bracket could not load"
          message={error}
          onRetry={() => void load()}
          className="mb-4"
        />
      )}

      {!loading && state && (
        <>
          {!state.bracketId ? (
            <Card
              title="Create the knockout bracket"
              description="The bracket starts with eight empty quarter-final slots. The admin places every team by hand."
            >
              <Button onClick={() => void doCreateBracket()} disabled={busy !== null}>
                {busy === 'create' ? 'Creating…' : 'Create bracket'}
              </Button>
            </Card>
          ) : (
            <>
              <Card
                eyebrow="Step 1"
                title="Quarter-final slots"
                description={
                  state.locked
                    ? 'The bracket is locked. Slots can no longer change.'
                    : 'Choose a team for each slot. Every change is written to the audit log.'
                }
                className="mb-6"
                footer={
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      onClick={() => setLockOpen(true)}
                      disabled={busy !== null || state.locked || !canLock}
                    >
                      Lock bracket
                    </Button>
                    <Badge tone={state.locked ? 'ink' : 'gold'}>
                      {state.locked ? 'Locked' : 'Draft'}
                    </Badge>
                    <span className="text-xs font-medium text-ink-500">
                      {assignedTeams.length}/8 teams placed
                    </span>
                    {!canLock && !state.locked && (
                      <span className="text-xs font-medium text-brand-700">
                        All eight slots need distinct teams.
                      </span>
                    )}
                  </div>
                }
              >
                <div className="grid gap-3 md:grid-cols-2">
                  {QUARTER_FINAL_PAIRS.map(({ matchId, slotA, slotB }) => (
                    <div
                      key={matchId}
                      className="rounded-lg border border-cream-300 bg-cream-50 p-3"
                    >
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">
                        {MATCH_LABELS[matchId]}
                      </p>
                      <div className="space-y-2">
                        {[slotA, slotB].map((slot) => (
                          <label
                            key={slot}
                            className="flex flex-col gap-1 text-xs font-semibold text-ink-600"
                          >
                            Slot {slot}
                            <select
                              value={state.slots[slot] ?? ''}
                              disabled={state.locked || busy !== null}
                              onChange={(event) =>
                                void doSetSlot(slot, event.target.value || null)
                              }
                              className="min-h-10 rounded-lg border-2 border-cream-300 bg-cream-50 px-2 py-1 text-sm text-ink-900 focus:border-brand-600 disabled:opacity-60"
                            >
                              <option value="">No team</option>
                              {optionsFor(slot).map((team) => (
                                <option key={team.id} value={team.id}>
                                  {team.name}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              <Card
                eyebrow="Step 2"
                title="Bracket"
                description="Semi-final and final teams are the winners of the previous round. They are never entered by hand."
                className="mb-6"
              >
                <div className="space-y-6">
                  <div>
                    <h3 className="mb-2 font-display text-sm text-ink-700">
                      Quarter-finals · 3 rounds · first to 2
                    </h3>
                    <div className="grid gap-3 md:grid-cols-2">
                      {roundMatches(state, ['QF1', 'QF2', 'QF3', 'QF4']).map(
                        (match) => (
                          <MatchCard key={match.id} match={match} teamName={teamName} />
                        ),
                      )}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 font-display text-sm text-ink-700">
                      Semi-finals · 3 rounds · first to 2
                    </h3>
                    <div className="grid gap-3 md:grid-cols-2">
                      {roundMatches(state, ['SF1', 'SF2']).map((match) => (
                        <MatchCard key={match.id} match={match} teamName={teamName} />
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 font-display text-sm text-ink-700">
                      Final · 5 rounds · first to 3
                    </h3>
                    <div className="grid gap-3 md:grid-cols-2">
                      <MatchCard
                        match={state.resolved.matches.F}
                        teamName={teamName}
                      />
                    </div>
                    {state.resolved.championTeamId && (
                      <p className="mt-2 text-sm font-semibold text-ink-900">
                        Champion: {teamName(state.resolved.championTeamId)}
                      </p>
                    )}
                  </div>
                </div>
              </Card>

              <Card
                title="Recent bracket changes"
                description="Slot changes and the lock are recorded with the actor, old value, and new value."
              >
                {audit.length === 0 ? (
                  <p className="text-sm text-ink-600">No bracket changes yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {audit.map((row) => (
                      <li
                        key={row.id}
                        className="rounded-lg border border-cream-200 bg-cream-50 px-3 py-2 text-sm text-ink-700"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <span className="font-semibold text-ink-900">
                            {row.actorLabel}
                          </span>
                          <span className="text-xs text-ink-500">
                            {new Date(row.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <p className="mt-1">
                          {row.action === 'bracket_locked'
                            ? 'Locked the knockout bracket'
                            : row.action === 'create' && row.slot === null
                              ? 'Created the knockout bracket'
                              : row.slot
                                ? `${row.slot}: ${
                                    row.fromTeamId
                                      ? teamName(row.fromTeamId)
                                      : 'empty'
                                  } → ${
                                    row.toTeamId
                                      ? teamName(row.toTeamId)
                                      : 'empty'
                                  }`
                                : 'Updated the knockout bracket'}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          )}
        </>
      )}

      {lockOpen && state && (
        <Modal
          title="Lock the knockout bracket?"
          description="Locking creates the four quarter-final matches. Slots can never change after this."
          onClose={() => setLockOpen(false)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => setLockOpen(false)}
                disabled={busy !== null}
              >
                Cancel
              </Button>
              <Button onClick={() => void doLockBracket()} disabled={busy !== null}>
                {busy === 'lock' ? 'Locking…' : 'Lock bracket'}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink-700">
            The eight quarter-finalists are final. Semi-finals and the final will
            fill in automatically from the winners.
          </p>
          <p className="mt-2 rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
            This cannot be undone.
          </p>
        </Modal>
      )}

      {busy && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/30"
          aria-hidden="true"
        >
          <div className="rounded-xl bg-cream-50 px-6 py-4 text-center shadow-xl">
            <LoadingState label="Working…" />
          </div>
        </div>
      )}
    </>
  )
}
