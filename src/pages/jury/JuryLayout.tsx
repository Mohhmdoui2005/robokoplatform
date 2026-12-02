/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { RoleShell } from '../../components/layout/RoleShell'

const nav = [{ to: '/jury', label: 'My arena', end: true }]

export function JuryLayout() {
  return <RoleShell title="Jury" nav={nav} />
}
