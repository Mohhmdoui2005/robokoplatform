/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { RoleShell } from '../../components/layout/RoleShell'

const nav = [
  { to: '/participant', label: 'Dashboard', end: true },
  { to: '/participant/matches', label: 'Matches' },
  { to: '/participant/standings', label: 'Standings' },
]

export function ParticipantLayout() {
  return <RoleShell title="Participant" nav={nav} />
}
