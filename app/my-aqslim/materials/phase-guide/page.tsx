import { redirect } from 'next/navigation'
import { getPatientPortalData } from '@/lib/patient-portal'
import { getPhaseGuide, phaseGuideDocument } from '@/lib/phase-materials'
import { privatePhaseGuidesEnabled } from '@/lib/private-phase-guide-store'
import { PhaseGuideView } from './phase-guide-view'

export const dynamic = 'force-dynamic'

export default async function PhaseGuidePage() {
  const data = await getPatientPortalData()
  if (!data) redirect('/onboarding')

  const guide = getPhaseGuide(data.phase)
  if (!guide) redirect('/my-aqslim/materials')

  const previewReview = privatePhaseGuidesEnabled()
  return <PhaseGuideView data={data} guide={guide} previewReview={previewReview} fullGuide={previewReview ? phaseGuideDocument(data.phase) : null} />
}
