import { Badge } from '../ui/Badge'
import { Card } from '../ui/Card'
import {
  PHASE1_TARGET_MATCHES,
  summarizeTeamMatches,
  type Phase1Team,
} from '../../lib/phase1Validation'

export function TeamMatchSummary({
  teams,
  matches,
}: {
  teams: Phase1Team[]
  matches: ReadonlyArray<{ teamAId: string; teamBId: string }>
}) {
  const summary = summarizeTeamMatches(teams, matches)
  const complete = summary.filter((row) => row.count === PHASE1_TARGET_MATCHES).length
  const missing = summary.filter((row) => row.count < PHASE1_TARGET_MATCHES).length
  const extra = summary.filter((row) => row.count > PHASE1_TARGET_MATCHES).length

  return (
    <Card
      title="Team match counts"
      description={`Each team should have ${PHASE1_TARGET_MATCHES} Phase 1 matches. Counts include every match in this phase, regardless of status.`}
      className="mt-6"
    >
      <div className="flex flex-wrap gap-2">
        <Badge tone="neutral">{summary.length} teams</Badge>
        <Badge tone="gold">{complete} complete</Badge>
        {missing > 0 && <Badge tone="softRed">{missing} missing matches</Badge>}
        {extra > 0 && <Badge tone="red">{extra} over target</Badge>}
      </div>

      {summary.length === 0 ? (
        <p className="mt-4 text-sm text-ink-600">
          Add teams first. Match counts appear here once teams exist.
        </p>
      ) : (
        <div className="mt-4 max-h-96 overflow-auto rounded-lg border border-cream-300">
          <table className="min-w-full text-left text-sm">
          <caption className="sr-only">Matches per team and scheduling gap</caption>
            <thead className="sticky top-0 bg-cream-100 text-xs uppercase tracking-wide text-ink-600">
              <tr>
                <th scope="col" className="px-3 py-2 font-bold">Team</th>
                <th scope="col" className="px-3 py-2 font-bold">Matches</th>
                <th scope="col" className="px-3 py-2 text-right font-bold">Gap</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cream-200">
              {summary.map((row) => (
                <tr key={row.team.id}>
                  <td className="px-3 py-2 font-semibold text-ink-900">
                    {row.team.name}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-ink-700">
                    {row.count} / {PHASE1_TARGET_MATCHES}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {row.missing > 0 ? (
                      <Badge tone="gold">
                        {row.missing} missing
                      </Badge>
                    ) : row.extra > 0 ? (
                      <Badge tone="red">{row.extra} over</Badge>
                    ) : (
                      <Badge tone="neutral">Complete</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
