/* Hallmark · system: design.md · macrostructure: Workbench · genre: modern-minimal */
import { PageHeader } from '../../components/ui/PageHeader'
import { TeamStatusBoard } from '../../components/organizer/TeamStatusBoard'

export function InspectionPage() {
  return (
    <>
      <PageHeader
        title="Technical inspection"
        description="Record the technical inspection status for each team."
      />
      <TeamStatusBoard mode="inspection" />
    </>
  )
}
