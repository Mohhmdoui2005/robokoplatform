/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/AuthProvider'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { ErrorState } from '../../components/ui/ErrorState'
import { LoadingState } from '../../components/ui/LoadingState'
import { PageHeader } from '../../components/ui/PageHeader'
import { fetchArena, type Arena } from '../../data/dohyos'

type LoadState = 'loading' | 'ready' | 'error'

export function ArenaPage() {
  const { state } = useAuth()
  const arenaId = state.status === 'signed_in' ? state.profile.arenaId : null

  const [arena, setArena] = useState<Arena | null>(null)
  const [loadState, setLoadState] = useState<LoadState>(
    arenaId ? 'loading' : 'ready',
  )
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!arenaId) {
      setArena(null)
      setLoadState('ready')
      return
    }

    let cancelled = false
    setLoadState('loading')

    fetchArena(arenaId)
      .then((row) => {
        if (cancelled) return
        setArena(row)
        setLoadState('ready')
      })
      .catch((error) => {
        if (cancelled) return
        console.error('Could not load the assigned arena.', error)
        setLoadState('error')
      })

    return () => {
      cancelled = true
    }
  }, [arenaId, attempt])

  return (
    <>
      <PageHeader
        title="My arena"
        description="You enter results only for your assigned Dohyo."
      />

      <Card
        title="Assigned arena"
        footer={
          <span className="text-xs font-medium text-ink-500">
            The admin assigns each jury member to one Dohyo.
          </span>
        }
      >
        {loadState === 'loading' && <LoadingState label="Loading your Dohyo…" />}

        {loadState === 'error' && (
          <ErrorState
            title="Dohyo not loaded"
            message="Your assigned arena could not be loaded. Check the connection and try again."
            onRetry={() => setAttempt((value) => value + 1)}
          />
        )}

        {loadState === 'ready' && arena && (
          <div className="rounded-lg border-2 border-brand-600/30 bg-brand-100/40 px-4 py-6 text-center">
            <p className="text-sm font-semibold text-gold-700">
              You are assigned to
            </p>
            <p className="mt-2 font-display text-3xl uppercase tracking-tight text-ink-900">
              {arena.name}
            </p>
            <p className="mt-2 text-sm leading-relaxed text-ink-600">
              Dohyo {arena.number}. You can enter results for matches on this
              Dohyo only.
            </p>
          </div>
        )}

        {loadState === 'ready' && !arena && (
          <p className="text-sm leading-relaxed text-ink-600" role="status">
            No Dohyo is assigned to this account yet. Ask the admin to assign
            one.
          </p>
        )}
      </Card>

      <Card title="What you can write" className="mt-4">
        <ul className="space-y-3 text-sm leading-relaxed text-ink-600">
          <li className="flex items-center justify-between gap-3">
            <span>Round outcomes</span>
            <Badge tone="red">Jury</Badge>
          </li>
          <li className="flex items-center justify-between gap-3">
            <span>Mini-game totals</span>
            <Badge tone="red">Jury</Badge>
          </li>
          <li className="flex items-center justify-between gap-3">
            <span>Warnings</span>
            <Badge tone="red">Jury</Badge>
          </li>
        </ul>
      </Card>
    </>
  )
}
