/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { Modal } from '../../components/ui/Modal'
import { PageHeader } from '../../components/ui/PageHeader'
import { fetchArenas, type Arena } from '../../data/dohyos'
import {
  clearGroupDraw,
  createGroupMatches,
  fetchGroupMatches,
  fetchGroupPhaseState,
  lockGroupDraw,
  lockPhase1,
  previewGroupDraw,
  updateGroupMatchSchedule,
  type GroupDrawPreview,
  type GroupMatch,
  type GroupPhaseState,
} from '../../data/groups'
import { checkBackToBack } from '../../lib/groupDraw'
import { describeMatchError } from '../../lib/matchErrors'

const LEVEL_NAMES: Record<number, string> = {
  1: 'Shogun',
  2: 'Samurai',
  3: 'Ashigaru',
}

function levelForRank(rank: number): number {
  if (rank <= 5) return 1
  if (rank <= 10) return 2
  return 3
}

function parseOrder(value: string | undefined): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0
}

export function GroupsPage() {
  const [state, setState] = useState<GroupPhaseState | null>(null)
  const [arenas, setArenas] = useState<Arena[]>([])
  const [groupMatches, setGroupMatches] = useState<GroupMatch[]>([])
  const [schedule, setSchedule] = useState<
    Record<string, { arenaId: string; order: string }>
  >({})
  const [preview, setPreview] = useState<GroupDrawPreview | null>(null)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const [lockConfirmOpen, setLockConfirmOpen] = useState(false)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [nextState, nextArenas] = await Promise.all([
        fetchGroupPhaseState(),
        fetchArenas(),
      ])

      setState(nextState)
      setArenas(nextArenas)

      if (nextState.matchesCreated && nextState.groupPhaseId) {
        const matches = await fetchGroupMatches(nextState.groupPhaseId)
        setGroupMatches(matches)
        setSchedule(
          Object.fromEntries(
            matches.map((match) => [
              match.id,
              {
                arenaId: match.arenaId ?? '',
                order: String(match.matchOrder),
              },
            ]),
          ),
        )
      } else {
        setGroupMatches([])
        setSchedule({})
      }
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
    const map = new Map((state?.teams ?? []).map((team) => [team.id, team.name]))
    return (id: string) => map.get(id) ?? id
  }, [state])

  const arenaName = useMemo(() => {
    const map = new Map(arenas.map((arena) => [arena.id, arena.name]))
    return (id: string | null) => (id ? map.get(id) ?? 'Unknown arena' : 'No arena')
  }, [arenas])

  const top15 = state?.standings.standings.slice(0, 15) ?? []
  const cutoffTie = state?.standings.cutoff.unresolvedTie ?? false

  const backToBackWarnings = useMemo(() => {
    const warnings = new Map<string, string[]>()

    for (const match of groupMatches) {
      const order = parseOrder(schedule[match.id]?.order)
      const others = groupMatches
        .filter((other) => other.id !== match.id)
        .map((other) => ({
          teamAId: other.teamAId,
          teamBId: other.teamBId,
          matchOrder: parseOrder(schedule[other.id]?.order),
        }))

      const messages = [
        checkBackToBack(match.teamAId, order, others),
        checkBackToBack(match.teamBId, order, others),
      ].filter((message): message is string => Boolean(message))

      if (messages.length > 0) {
        warnings.set(match.id, [...new Set(messages)])
      }
    }

    return warnings
  }, [groupMatches, schedule])

  async function doLockPhase1() {
    if (!state) return
    setBusy('lockPhase1')
    setError(null)
    try {
      const result = await lockPhase1(state.standings)
      setNotice(result.message)
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function doPreviewDraw() {
    setBusy('previewDraw')
    setError(null)
    try {
      const result = await previewGroupDraw()
      setPreview(result)
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function doLockDraw() {
    if (!preview) return
    setBusy('lockDraw')
    setError(null)
    try {
      const result = await lockGroupDraw(preview.groups)
      setNotice(result.message)
      setPreview(null)
      setLockConfirmOpen(false)
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function doCreateMatches() {
    setBusy('createMatches')
    setError(null)
    try {
      const result = await createGroupMatches()
      setNotice(result.message)
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function doClearDraw() {
    setBusy('clearDraw')
    setError(null)
    try {
      const result = await clearGroupDraw()
      setNotice(result.message)
      setPreview(null)
      setClearConfirmOpen(false)
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  async function doSaveSchedule() {
    setBusy('saveSchedule')
    setError(null)
    try {
      for (const match of groupMatches) {
        const draft = schedule[match.id]
        if (!draft) continue
        const nextArena = draft.arenaId || null
        const nextOrder = parseOrder(draft.order)
        if (nextArena === match.arenaId && nextOrder === match.matchOrder) continue
        await updateGroupMatchSchedule(match.id, nextArena, nextOrder)
      }
      setNotice('Group match schedule saved.')
      await load()
    } catch (caught) {
      setError(describeMatchError(caught))
    } finally {
      setBusy(null)
    }
  }

  const matchesByGroup = useMemo(() => {
    const byLabel = new Map<string, GroupMatch[]>()
    for (const match of groupMatches) {
      const label = match.groupLabel ?? '?'
      const list = byLabel.get(label) ?? []
      list.push(match)
      byLabel.set(label, list)
    }
    return [...byLabel.entries()].sort(([left], [right]) => left.localeCompare(right))
  }, [groupMatches])

  return (
    <>
      <PageHeader
        title="Group phase"
        description="Lock Phase 1, assign levels, draw groups A–E, create the 15 group matches, and set their arena and order."
      />

      {notice && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-gold-500/50 bg-gold-100 px-3 py-2 text-sm font-medium text-ink-800"
        >
          {notice}
        </p>
      )}

      {loading && <LoadingState label="Loading group phase…" className="py-12" />}

      {!loading && error && (
        <ErrorState
          title="Group phase could not load"
          message={error}
          onRetry={() => void load()}
          className="mb-4"
        />
      )}

      {!loading && state && (
        <>
          <Card
            eyebrow="Step 1"
            title="Phase 1 lock"
            description={
              cutoffTie
                ? 'An unresolved tie touches the 15th-place cutoff. Resolve it with a playoff before locking.'
                : 'Ranks 1–5 become level 1 (Shogun), 6–10 level 2 (Samurai), 11–15 level 3 (Ashigaru).'
            }
            className="mb-6"
          >
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <Button
                onClick={() => void doLockPhase1()}
                disabled={busy !== null || cutoffTie || state.drawLocked}
              >
                {busy === 'lockPhase1'
                  ? 'Locking…'
                  : state.phase1Locked
                    ? 'Re-lock Phase 1'
                    : 'Lock Phase 1 & assign levels'}
              </Button>
              {cutoffTie && <Badge tone="red">Cutoff tie — playoff needed</Badge>}
              {state.phase1Locked && (
                <Badge tone="neutral">Levels assigned</Badge>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
          <caption className="sr-only">Group standings</caption>
                <thead className="bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-bold">Rank</th>
                    <th scope="col" className="px-3 py-2 font-bold">Team</th>
                    <th scope="col" className="px-3 py-2 font-bold">Points</th>
                    <th scope="col" className="px-3 py-2 font-bold">Mini-game</th>
                    <th scope="col" className="px-3 py-2 font-bold">Warnings</th>
                    <th scope="col" className="px-3 py-2 font-bold">Level</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cream-200">
                  {top15.map((row) => {
                    const level = levelForRank(row.rank)
                    return (
                      <tr key={row.teamId}>
                        <td className="px-3 py-2 font-bold tabular-nums text-ink-900">
                          {row.rank}
                          {row.unresolvedTie && (
                            <span className="ml-1 text-brand-700" title="Unresolved tie">
                              *
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-semibold text-ink-900">
                          {row.teamName ?? row.teamId}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-ink-700">{row.points}</td>
                        <td className="px-3 py-2 tabular-nums text-ink-700">
                          {row.miniGamePoints}
                        </td>
                        <td className="px-3 py-2 tabular-nums text-ink-700">
                          {row.warnings}
                        </td>
                        <td className="px-3 py-2">
                          <Badge tone={level === 1 ? 'ink' : level === 2 ? 'gold' : 'softRed'}>
                            {level} · {LEVEL_NAMES[level]}
                          </Badge>
                        </td>
                      </tr>
                    )
                  })}
                  {top15.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-3 py-4 text-center text-ink-500">
                        No Phase 1 results yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {cutoffTie && (
              <div className="mt-4 space-y-2">
                {state.standings.unresolvedTies
                  .filter((tie) => tie.touchesCutoff)
                  .map((tie) => (
                    <div
                      key={`${tie.rank}-${tie.teamIds.join('-')}`}
                      className="rounded-lg border border-brand-600/40 bg-brand-100/50 p-3 text-sm text-brand-800"
                    >
                      <span className="font-semibold">Rank {tie.rank}:</span>{' '}
                      {tie.teamIds.map(teamName).join(' vs ')}
                    </div>
                  ))}
              </div>
            )}
          </Card>

          <Card
            eyebrow="Step 2"
            title="Group draw"
            description={
              state.drawLocked
                ? 'The draw is locked. Clear it to run a new draw before any results are recorded.'
                : state.phase1Locked
                  ? 'Draw one team of each level into groups A–E. Preview, redo freely, then lock.'
                  : 'Lock Phase 1 first to assign the levels used by the draw.'
            }
            className="mb-6"
          >
            {!state.phase1Locked && (
              <p className="text-sm text-ink-600">
                Levels are not assigned yet, so a draw cannot be generated.
              </p>
            )}

            {state.phase1Locked && !state.drawLocked && (
              <>
                {!preview && (
                  <Button onClick={() => void doPreviewDraw()} disabled={busy !== null}>
                    {busy === 'previewDraw' ? 'Drawing…' : 'Preview draw'}
                  </Button>
                )}

                {preview && (
                  <>
                    <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                      {preview.groups.map((group) => (
                        <div
                          key={group.label}
                          className="rounded-lg border border-cream-300 bg-cream-50 p-3"
                        >
                          <div className="mb-2 flex items-center gap-2">
                            <Badge tone="ink">Group {group.label}</Badge>
                          </div>
                          <ul className="space-y-1 text-sm text-ink-800">
                            <li>
                              <span className="font-semibold">L1</span>{' '}
                              {teamName(group.level1TeamId)}
                            </li>
                            <li>
                              <span className="font-semibold">L2</span>{' '}
                              {teamName(group.level2TeamId)}
                            </li>
                            <li>
                              <span className="font-semibold">L3</span>{' '}
                              {teamName(group.level3TeamId)}
                            </li>
                          </ul>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => void doPreviewDraw()}
                        disabled={busy !== null}
                      >
                        Redo draw
                      </Button>
                      <Button
                        onClick={() => setLockConfirmOpen(true)}
                        disabled={busy !== null}
                      >
                        Lock draw
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}

            {state.drawLocked && (
              <div className="flex flex-wrap items-center gap-3">
                <Badge tone="neutral">Draw locked</Badge>
                {!state.matchesCreated && (
                  <Button onClick={() => void doCreateMatches()} disabled={busy !== null}>
                    {busy === 'createMatches'
                      ? 'Creating…'
                      : 'Create 15 group matches'}
                  </Button>
                )}
                {state.matchesCreated && (
                  <Badge tone="gold">15 matches created</Badge>
                )}
                <Button
                  variant="secondary"
                  onClick={() => setClearConfirmOpen(true)}
                  disabled={busy !== null}
                >
                  Clear draw & matches
                </Button>
              </div>
            )}
          </Card>

          {state.matchesCreated && (
            <Card
              eyebrow="Step 3"
              title="Group match schedule"
              description="Set the arena and time slot (order) for each match. Back-to-back warnings are shown before saving."
              className="mb-6"
            >
              <div className="space-y-6">
                {matchesByGroup.map(([label, matches]) => (
                  <div key={label}>
                    <div className="mb-2 flex items-center gap-2">
                      <Badge tone="ink">Group {label}</Badge>
                      <span className="text-xs font-semibold uppercase tracking-wide text-ink-500">
                        {matches.length} matches
                      </span>
                    </div>
                    <div className="space-y-2">
                      {matches.map((match) => {
                        const draft = schedule[match.id] ?? {
                          arenaId: '',
                          order: '0',
                        }
                        const warnings = backToBackWarnings.get(match.id) ?? []
                        return (
                          <div
                            key={match.id}
                            className="rounded-lg border border-cream-300 bg-cream-50 p-3"
                          >
                            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                              <div className="min-w-0 flex-1 text-sm font-semibold text-ink-900">
                                {teamName(match.teamAId)}{' '}
                                <span className="text-ink-400">vs</span>{' '}
                                {teamName(match.teamBId)}
                                <div className="text-xs font-normal text-ink-500">
                                  {arenaName(match.arenaId)} · slot {match.matchOrder}
                                </div>
                              </div>

                              <label className="flex items-center gap-2 text-xs font-semibold text-ink-600">
                                Arena
                                <select
                                  value={draft.arenaId}
                                  onChange={(event) =>
                                    setSchedule((current) => ({
                                      ...current,
                                      [match.id]: {
                                        ...draft,
                                        arenaId: event.target.value,
                                      },
                                    }))
                                  }
                                  className="min-h-9 rounded-lg border-2 border-cream-300 bg-cream-50 px-2 py-1 text-sm text-ink-900 focus:border-brand-600"
                                >
                                  <option value="">No arena</option>
                                  {arenas.map((arena) => (
                                    <option key={arena.id} value={arena.id}>
                                      {arena.name}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label className="flex items-center gap-2 text-xs font-semibold text-ink-600">
                                Slot
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={draft.order}
                                  onChange={(event) =>
                                    setSchedule((current) => ({
                                      ...current,
                                      [match.id]: {
                                        ...draft,
                                        order: event.target.value,
                                      },
                                    }))
                                  }
                                  className="w-20 min-h-9 rounded-lg border-2 border-cream-300 bg-cream-50 px-2 py-1 text-sm tabular-nums text-ink-900 focus:border-brand-600"
                                />
                              </label>
                            </div>

                            {warnings.length > 0 && (
                              <ul className="mt-2 space-y-1">
                                {warnings.map((warning) => (
                                  <li
                                    key={warning}
                                    className="rounded border border-gold-500/50 bg-gold-100 px-2 py-1 text-xs font-medium text-ink-800"
                                  >
                                    {warning}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4">
                <Button onClick={() => void doSaveSchedule()} disabled={busy !== null}>
                  {busy === 'saveSchedule' ? 'Saving…' : 'Save schedule'}
                </Button>
              </div>
            </Card>
          )}
        </>
      )}

      {lockConfirmOpen && preview && (
        <Modal
          title="Lock this group draw?"
          description="This creates groups A–E with three teams each and records the draw in the audit log."
          onClose={() => setLockConfirmOpen(false)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => setLockConfirmOpen(false)}
                disabled={busy !== null}
              >
                Cancel
              </Button>
              <Button onClick={() => void doLockDraw()} disabled={busy !== null}>
                {busy === 'lockDraw' ? 'Locking…' : 'Lock draw'}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink-700">
            Teams can still be re-drawn by clearing the draw, but only before any
            group results are recorded.
          </p>
        </Modal>
      )}

      {clearConfirmOpen && (
        <Modal
          title="Clear the group draw?"
          description="This deletes all groups, group members, and the 15 group matches."
          onClose={() => setClearConfirmOpen(false)}
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => setClearConfirmOpen(false)}
                disabled={busy !== null}
              >
                Cancel
              </Button>
              <Button onClick={() => void doClearDraw()} disabled={busy !== null}>
                {busy === 'clearDraw' ? 'Clearing…' : 'Clear draw'}
              </Button>
            </>
          }
        >
          <p className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800">
            This cannot be undone. It is only allowed while no group results exist.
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
