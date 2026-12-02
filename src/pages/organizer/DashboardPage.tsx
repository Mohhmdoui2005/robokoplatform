/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { Link } from 'react-router-dom'
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { PageHeader } from '../../components/ui/PageHeader'

const sections = [
  {
    to: '/organizer/check-in',
    title: 'Check-in',
    description: 'Confirm which teams have arrived.',
  },
  {
    to: '/organizer/inspection',
    title: 'Technical inspection',
    description: 'Record the inspection status for each team.',
  },
  {
    to: '/organizer/matches',
    title: 'Matches',
    description: 'Call matches and keep the schedule moving.',
  },
]

export function OrganizerDashboardPage() {
  return (
    <>
      <PageHeader
        title="Floor control"
        description="Check-in, technical inspection, and match calls."
      />

      {/* Ordered by the floor's own sequence — the numbers carry the workflow. */}
      <ol className="divide-y divide-cream-300 border-y border-cream-300">
        {sections.map((section, index) => (
          <li key={section.to}>
            <Link
              to={section.to}
              className="group flex items-baseline gap-4 py-4 sm:gap-6"
            >
              <span className="w-10 shrink-0 font-display text-2xl tabular-nums text-ink-400">
                {String(index + 1).padStart(2, '0')}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display text-xl uppercase leading-tight text-ink-900 group-hover:text-brand-700">
                  {section.title}
                </span>
                <span className="mt-1 block text-sm leading-relaxed text-ink-600">
                  {section.description}
                </span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-brand-700 underline decoration-gold-400 decoration-2 underline-offset-4">
                Open
              </span>
            </Link>
          </li>
        ))}
      </ol>

      <Card title="Six dohyos, one clock" className="mt-8">
        <p className="text-sm leading-relaxed text-ink-600">
          All six dohyos run at the same time. Calls follow the match status
          from scheduled to called to in progress to finished.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <Badge key={n} tone="neutral">
              Dohyo {n}
            </Badge>
          ))}
        </div>
      </Card>
    </>
  )
}
