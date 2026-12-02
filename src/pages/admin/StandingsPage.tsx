/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { PageHeader } from '../../components/ui/PageHeader'

const levels = [
  { level: 'Level 1', ranks: 'Ranks 1–5', name: 'Shogun', tone: 'gold' },
  { level: 'Level 2', ranks: 'Ranks 6–10', name: 'Samurai', tone: 'softRed' },
  { level: 'Level 3', ranks: 'Ranks 11–15', name: 'Ashigaru', tone: 'neutral' },
] as const

export function StandingsPage() {
  return (
    <>
      <PageHeader
        title="Standings"
        description="Standings are computed per phase, only from that phase's matches."
      />

      <Card title="Levels">
        <ul className="divide-y divide-cream-200">
          {levels.map((item) => (
            <li
              key={item.level}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div>
                <p className="text-sm font-semibold text-ink-900">
                  {item.level}
                </p>
                <p className="text-sm text-ink-600">{item.ranks}</p>
              </div>
              <Badge tone={item.tone}>{item.name}</Badge>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Unresolved ties" className="mt-4">
        <p className="text-sm leading-relaxed text-ink-600">
          Points, then mini-game points, then fewer warnings. Any tie still left
          is flagged for the admin, who can create a playoff match between the
          tied teams.
        </p>
      </Card>
    </>
  )
}
