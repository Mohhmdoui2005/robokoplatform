/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { Badge } from '../../components/ui/Badge'
import { Card } from '../../components/ui/Card'
import { PageHeader } from '../../components/ui/PageHeader'
import {
  PHASE1_MATCH_COUNT,
  PHASE1_SCHEDULE,
  PHASE1_SLOT_COUNT,
  PHASE1_TEAM_COUNT,
} from '../../data/phase1Schedule'

const podTeams = new Map<number, string[]>()
for (const match of PHASE1_SCHEDULE) {
  const teams = podTeams.get(match.pod) ?? []
  for (const name of [match.teamAName, match.teamBName]) {
    if (!teams.includes(name)) teams.push(name)
  }
  podTeams.set(match.pod, teams)
}

const pods = [...podTeams.entries()].sort(([left], [right]) => left - right)

export function MatchesPage() {
  return (
    <>
      <PageHeader
        title="Phase 1 matches"
        description="Fixed schedule: 10 pods of four, round-robin inside each pod, three matches per team. This page reads the pre-generated schedule and never waits on the database."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="neutral">
          {PHASE1_MATCH_COUNT} match{PHASE1_MATCH_COUNT === 1 ? '' : 'es'}
        </Badge>
        <Badge tone="neutral">{PHASE1_TEAM_COUNT} teams</Badge>
        <Badge tone="neutral">{PHASE1_SLOT_COUNT} slots</Badge>
        <Badge tone="gold">Target 3 each</Badge>
      </div>

      <Card
        className="mt-4"
        title="Pods"
        description="Each pod plays a full round-robin: every team meets the other three once."
      >
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {pods.map(([pod, teams]) => (
            <div
              key={pod}
              className="rounded-lg border border-cream-300 bg-cream-50 p-3"
            >
              <p className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">
                Pod {pod}
              </p>
              <ul className="space-y-1 text-sm font-semibold text-ink-900">
                {teams.map((team) => (
                  <li key={team}>{team}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <Card
        className="mt-4"
        title="Schedule"
        description="Six matches run in every slot, one on each dohyo."
      >
        <div className="overflow-x-auto rounded-xl border border-cream-300 bg-cream-50">
          <table className="min-w-full text-left text-sm">
            <caption className="sr-only">Fixed Phase 1 match schedule</caption>
            <thead className="bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
              <tr>
                <th scope="col" className="px-3 py-3 font-bold">Slot</th>
                <th scope="col" className="px-3 py-3 font-bold">Dohyo</th>
                <th scope="col" className="px-3 py-3 font-bold">Pod</th>
                <th scope="col" className="px-3 py-3 font-bold">Team A</th>
                <th scope="col" className="px-3 py-3 font-bold">Team B</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {PHASE1_SCHEDULE.map((match) => (
                <tr key={`${match.slot}-${match.arenaNumber}`}>
                  <td className="px-3 py-3 tabular-nums text-ink-700">
                    {match.slot}
                  </td>
                  <td className="px-3 py-3 text-ink-700">
                    Dohyo {match.arenaNumber}
                  </td>
                  <td className="px-3 py-3 tabular-nums text-ink-600">
                    {match.pod}
                  </td>
                  <td className="px-3 py-3 font-semibold text-ink-900">
                    {match.teamAName}
                  </td>
                  <td className="px-3 py-3 font-semibold text-ink-900">
                    {match.teamBName}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="mt-3 text-xs leading-relaxed text-ink-500">
        This page is static. The same 60 pairings were written to the database, so
        juries and participants see the same schedule. Pairings are not generated
        or rearranged at runtime.
      </p>
    </>
  )
}
