/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { RoleShell } from '../../components/layout/RoleShell'

const nav = [
  { to: '/organizer', label: 'Dashboard', end: true },
  { to: '/organizer/check-in', label: 'Check-in' },
  { to: '/organizer/inspection', label: 'Inspection' },
  { to: '/organizer/matches', label: 'Matches' },
]

export function OrganizerLayout() {
  return <RoleShell title="Organizer" nav={nav} />
}
