/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { PageHeader } from '../../components/ui/PageHeader'
import { TeamStatusBoard } from '../../components/organizer/TeamStatusBoard'

export function CheckInPage() {
  return (
    <>
      <PageHeader
        title="Check-in"
        description="Confirm which teams have arrived before their first match."
      />
      <TeamStatusBoard mode="check-in" />
    </>
  )
}
