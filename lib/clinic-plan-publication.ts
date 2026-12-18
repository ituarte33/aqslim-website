import { getClinicPlanReadiness } from './clinic-plan-readiness.ts'
import type { ClinicEditorPlan } from './clinic-plan-cycle.ts'
export function clinicPublicationProblem(draft:ClinicEditorPlan, expected:{expectedDraftId?:unknown;expectedDraftUpdatedAt?:unknown}) {
  if ((expected.expectedDraftId !== undefined && expected.expectedDraftId !== draft.id) || (expected.expectedDraftUpdatedAt !== undefined && expected.expectedDraftUpdatedAt !== draft.updatedAt)) return {status:409,error:'draft_changed_since_review'}
  if (draft.status !== 'Ready for Review') return {status:409,error:'plan_not_ready_for_publication'}
  const readiness=getClinicPlanReadiness(draft)
  if (!readiness.ready) return {status:400,error:'plan_not_ready',missing:readiness.checks.filter(c=>!c.passed).map(c=>c.key)}
  return null
}
