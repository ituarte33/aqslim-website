import { type ClinicPlanReadinessData } from './clinic-plan-readiness.ts'
import { type clinicalCycleBaseline } from './clinic-patient-workflow.ts'

export type ClinicEditorPlan = ClinicPlanReadinessData & { id?: string; updatedAt?: string; status?: string }
export type ClinicCycleBaseline = ReturnType<typeof clinicalCycleBaseline>
export const emptyClinicEditorPlan: ClinicEditorPlan = { planLabel: '', dietName: '', phase: 'Sin fase', phaseWeek: 1, treatmentStart: '', phaseStart: '', specialInstructions: '', kenkhoTier: 'Clinic', visitCadenceDays: 7, calorieTarget: null, startingWeightKg: null, currentWeightKg: null, goalWeightKg: null }

export function initializeClinicPlanDraft(data:{draft?:ClinicEditorPlan|null;livePlan?:ClinicEditorPlan|null;cycleBaseline?:ClinicCycleBaseline}) {
  const loaded = { ...emptyClinicEditorPlan, ...(data.draft?.status !== 'Published' ? data.livePlan : {}), ...(data.draft ?? data.livePlan ?? {}) }
  const baseline = data.cycleBaseline
  let message = ''
  if ((!data.draft || data.draft.status === 'Published') && baseline && (!loaded.startingWeightKg || (baseline.restart && baseline.date > (loaded.treatmentStart || '')))) {
    const newCycle = !loaded.treatmentStart || baseline.date > loaded.treatmentStart
    if (newCycle || !loaded.startingWeightKg) {
      loaded.startingWeightKg = baseline.startingWeightKg
      loaded.currentWeightKg = baseline.currentWeightKg
      loaded.goalWeightKg = baseline.goalWeightKg ?? loaded.goalWeightKg
      if (newCycle) { loaded.treatmentStart = baseline.date; loaded.phaseStart = baseline.date; loaded.phaseWeek = 1 }
      loaded.status = 'Draft'
      message = baseline.startingWeightKg ? 'Peso inicial tomado de la consulta registrada. Revisa el borrador antes de publicar.' : 'Falta el peso medido de la consulta inicial o de Re-Inicio. No se utilizará un peso anterior.'
    }
  }
  return {draft:loaded,message}
}

export function selectCycleMeasurements<T extends {date:string|null}>(measurements:T[],cycleDate?:string|null) {
  return cycleDate && /^\d{4}-\d{2}-\d{2}/.test(cycleDate)
    ? measurements.filter(m=>m.date && m.date.slice(0,10)>=cycleDate.slice(0,10)).sort((a,b)=>Date.parse(a.date!)-Date.parse(b.date!))
    : measurements
}
