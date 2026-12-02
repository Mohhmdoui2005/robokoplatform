import { useMemo, useState, type FormEvent } from 'react'
import {
  createPhase1Match,
  updatePhase1Match,
  type MatchDraft,
  type Phase1Match,
} from '../../data/matches'
import type { Arena } from '../../data/dohyos'
import type { TeamOption } from '../../data/teams'
import { describeMatchError } from '../../lib/matchErrors'
import {
  validateCandidates,
  type MatchCandidate,
} from '../../lib/phase1Validation'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'
import { MatchIssueList } from './MatchIssueList'

const selectClass =
  'mt-1 block min-h-11 w-full rounded-lg border-2 border-cream-300 bg-cream-50 px-3 py-2 text-base text-ink-900 focus:border-brand-600'

export function MatchFormDialog({
  phaseId,
  teams,
  arenas,
  existingMatches,
  match,
  onClose,
  onSaved,
}: {
  phaseId: string
  teams: TeamOption[]
  arenas: Arena[]
  existingMatches: Phase1Match[]
  match: Phase1Match | null
  onClose: () => void
  onSaved: () => void
}) {
  const [teamAId, setTeamAId] = useState(match?.teamAId ?? '')
  const [teamBId, setTeamBId] = useState(match?.teamBId ?? '')
  const [arenaId, setArenaId] = useState(match?.arenaId ?? '')
  const [order, setOrder] = useState(String(match?.matchOrder ?? 0))
  const [busy, setBusy] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)

  const orderText = order.trim()
  const matchOrder = orderText === '' ? null : Number(orderText)
  const teamAName = teams.find((team) => team.id === teamAId)?.name ?? ''
  const teamBName = teams.find((team) => team.id === teamBId)?.name ?? ''
  const arenaName = arenas.find((arena) => arena.id === arenaId)?.name ?? ''

  const validation = useMemo(() => {
    const candidate: MatchCandidate = {
      key: 'draft',
      teamAId: teamAId || null,
      teamBId: teamBId || null,
      arenaId: arenaId || null,
      matchOrder,
      teamALabel: teamAName,
      teamBLabel: teamBName,
      arenaLabel: arenaName,
      orderLabel: orderText,
    }

    return validateCandidates({
      candidates: [candidate],
      existing: existingMatches,
      teams,
      arenas,
      editingId: match?.id,
    })
  }, [
    arenaId,
    arenaName,
    existingMatches,
    match?.id,
    matchOrder,
    orderText,
    teamAId,
    teamAName,
    teamBId,
    teamBName,
    teams,
    arenas,
  ])

  const result = validation.rows[0]
  const errors = result?.errors ?? []
  const warnings = result?.warnings ?? []

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (errors.length > 0) return

    setBusy(true)
    setServerError(null)

    const draft: MatchDraft = {
      teamAId,
      teamBId,
      arenaId,
      matchOrder: matchOrder as number,
    }

    try {
      if (match) {
        await updatePhase1Match(match.id, draft)
      } else {
        await createPhase1Match(phaseId, draft)
      }
      onSaved()
    } catch (caught) {
      setServerError(describeMatchError(caught, 'save'))
      setBusy(false)
    }
  }

  return (
    <Modal
      title={match ? 'Edit Phase 1 match' : 'Add Phase 1 match'}
      description="Pairings are entered by hand. The form never generates or rearranges matches."
      onClose={busy ? () => undefined : onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="phase1-match-form"
            disabled={busy || errors.length > 0}
          >
            {busy ? 'Saving…' : match ? 'Save changes' : 'Add match'}
          </Button>
        </>
      }
    >
      <form id="phase1-match-form" className="space-y-4" onSubmit={submit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="match-team-a"
              className="text-sm font-semibold text-ink-700"
            >
              Team A
            </label>
            <select
              id="match-team-a"
              value={teamAId}
              onChange={(event) => setTeamAId(event.target.value)}
              className={selectClass}
            >
              <option value="">Select team</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="match-team-b"
              className="text-sm font-semibold text-ink-700"
            >
              Team B
            </label>
            <select
              id="match-team-b"
              value={teamBId}
              onChange={(event) => setTeamBId(event.target.value)}
              className={selectClass}
            >
              <option value="">Select team</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="match-arena"
              className="text-sm font-semibold text-ink-700"
            >
              Arena
            </label>
            <select
              id="match-arena"
              value={arenaId}
              onChange={(event) => setArenaId(event.target.value)}
              className={selectClass}
            >
              <option value="">Select arena</option>
              {arenas.map((arena) => (
                <option key={arena.id} value={arena.id}>
                  {arena.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="match-order"
              className="text-sm font-semibold text-ink-700"
            >
              Order / time slot
            </label>
            <input
              id="match-order"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={order}
              onChange={(event) => setOrder(event.target.value)}
              className={selectClass}
            />
            <p className="mt-1 text-xs text-ink-500">
              Matches with the same order run in the same time slot.
            </p>
          </div>
        </div>

        <MatchIssueList errors={errors} warnings={warnings} />

        {serverError && (
          <p
            role="alert"
            className="rounded-lg border border-brand-600/40 bg-brand-100/70 px-3 py-2 text-sm font-medium text-brand-800"
          >
            {serverError}
          </p>
        )}
      </form>
    </Modal>
  )
}
