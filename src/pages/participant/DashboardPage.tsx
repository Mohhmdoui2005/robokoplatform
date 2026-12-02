/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { Link } from 'react-router-dom'
import { PageHeader } from '../../components/ui/PageHeader'

export function ParticipantDashboardPage() {
  return (
    <>
      <PageHeader
        title="Team dashboard"
        description="One login per team, read-only."
      />

      {/* Unequal split: the match list is the frequent destination, the table
          is the reference. Different sizes carry the priority. */}
      <div className="grid gap-4 sm:grid-cols-[1.5fr_1fr]">
        <Link
          to="/participant/matches"
          className="group flex min-h-40 flex-col justify-between rounded-xl border border-cream-300 bg-cream-50 p-5 shadow-[var(--shadow-card)] transition-colors hover:border-gold-500"
        >
          <span className="text-sm font-semibold text-ink-500">
            Your schedule
          </span>
          <span className="font-display text-3xl uppercase leading-none text-ink-900 group-hover:text-brand-700">
            Matches
          </span>
          <span className="text-sm leading-relaxed text-ink-600">
            Every pairing your team is in, with the dohyo and slot for each.
          </span>
        </Link>

        <div className="flex flex-col justify-between border-t-2 border-ink-900 pt-3">
          <div>
            <p className="font-display text-lg uppercase leading-tight text-ink-900">
              Standings
            </p>
            <p className="mt-1 text-sm leading-relaxed text-ink-600">
              Phase 1, groups, and knockout as they are computed.
            </p>
          </div>
          <Link
            to="/participant/standings"
            className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-700 underline decoration-gold-400 decoration-2 underline-offset-4 hover:text-brand-800"
          >
            Read the tables
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>

      <p className="mt-8 border-t border-cream-300 pt-3 text-sm leading-relaxed text-ink-600">
        Your team cannot change results, mini-game scores, warnings, or special
        outcomes.
      </p>
    </>
  )
}
