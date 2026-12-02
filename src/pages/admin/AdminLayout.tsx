/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { RoleShell } from '../../components/layout/RoleShell'

const nav = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/teams', label: 'Teams' },
  { to: '/admin/accounts', label: 'Accounts' },
  { to: '/admin/matches', label: 'Matches' },
  { to: '/admin/standings', label: 'Standings' },
  { to: '/admin/groups', label: 'Groups' },
  { to: '/admin/knockout', label: 'Knockout' },
]

export function AdminLayout() {
  return <RoleShell title="Admin" nav={nav} />
}
