import type { MatchStatus } from '../../types'
import { Badge, type BadgeSize, type BadgeTone } from './Badge'

const statuses: Record<MatchStatus, { label: string; tone: BadgeTone }> = {
  scheduled: { label: 'Scheduled', tone: 'neutral' },
  called: { label: 'Called', tone: 'gold' },
  in_progress: { label: 'In progress', tone: 'red' },
  finished: { label: 'Finished', tone: 'ink' },
}

type StatusBadgeProps = {
  status: MatchStatus
  size?: BadgeSize
  className?: string
}

export function StatusBadge({
  status,
  size = 'md',
  className = '',
}: StatusBadgeProps) {
  const { label, tone } = statuses[status]
  return (
    <Badge tone={tone} size={size} className={className}>
      {label}
    </Badge>
  )
}
