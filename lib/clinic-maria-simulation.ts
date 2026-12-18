// This adapter has no network, credential, database or browser-storage operations.
// It acts on a fixed fictional patient only, using the production draft and publication rules.
import { clinicalCycleBaseline, uniqueVerifiedPatient, validWeight } from './clinic-patient-workflow.ts'
import { getClinicPlanReadiness } from './clinic-plan-readiness.ts'
import { clinicPublicationProblem } from './clinic-plan-publication.ts'
import { selectCycleMeasurements, type ClinicEditorPlan } from './clinic-plan-cycle.ts'
import { planBelongsToPatient } from './patient-portal-policy.ts'

export const SIM_PATIENT_ID='synthetic-maria-training'
export const SIM_EMAIL='maria@example.invalid'
const SIM_NAME='María Prueba · simulación'
const planId='synthetic-plan-maria'
const kgPerLb=1/2.2046226218
const initialPlan:ClinicEditorPlan={id:planId,planLabel:'Plan anterior · Jing',phase:'Jing',phaseWeek:1,treatmentStart:'2026-07-14',phaseStart:'2026-07-14',dietName:'Jing',specialInstructions:'DATOS FICTICIOS — ensayo de asignación',kenkhoTier:'Clinic',visitCadenceDays:7,calorieTarget:null,startingWeightKg:89.8,currentWeightKg:83.2,goalWeightKg:160*kgPerLb,status:'Published'}
const visit=(id:string,date:string,type:string,weight:number)=>({id,fields:{'ID Cliente':[SIM_PATIENT_ID],'Fecha Consulta':date,'Tipo de Consulta':type,'Peso (kg)':weight}})
export function createMariaPlanSimulation(date:string,measuredWeight:number,unit:'lb'|'kg') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || date<='2026-10-13' || !validWeight(measuredWeight) || !['lb','kg'].includes(unit)) throw new Error('INVALID_SYNTHETIC_MEASUREMENT')
  const restartKg=unit==='lb'?measuredWeight*kgPerLb:measuredWeight
  const consultations=[visit('synthetic-1','2026-07-14','Cliente Nuevo',89.8),visit('synthetic-2','2026-08-11','Cliente subsecuente',84.4),visit('synthetic-3','2026-10-13','Cliente subsecuente',83.2),visit('synthetic-restart',date,'Cliente Re-Inicio',restartKg)]
  const cycleBaseline=clinicalCycleBaseline(consultations,SIM_PATIENT_ID,160,'Lbs')
  let livePlan={...initialPlan},draft:ClinicEditorPlan|null=null,revision=0
  const archive:ClinicEditorPlan[]=[]
  const patient={id:SIM_PATIENT_ID,name:SIM_NAME}
  const checkScope=(id:string)=>{if(id!==SIM_PATIENT_ID) throw new Error('SYNTHETIC_SCOPE_MISMATCH')}
  return {
    read(id:string){checkScope(id);return {ok:true,readOnly:false,patient:{...patient},livePlan:{...livePlan},draft:draft?{...draft}:null,cycleBaseline}},
    save(id:string,value:ClinicEditorPlan,prepare:boolean){
      checkScope(id)
      if(prepare && !getClinicPlanReadiness(value).ready)throw new Error('SYNTHETIC_PLAN_NOT_READY')
      revision++
      draft={...value,id:'synthetic-draft-maria',status:prepare?'Ready for Review':'Draft',updatedAt:String(revision)}
      return {ok:true,draft:{...draft}}
    },
    publish(id:string,expected:ClinicEditorPlan,confirmation:string){
      checkScope(id)
      if(confirmation!=='PUBLICAR PLAN PREVIEW' || !draft || !expected.id || expected.updatedAt===undefined || clinicPublicationProblem(draft,{expectedDraftId:expected.id,expectedDraftUpdatedAt:expected.updatedAt}))throw new Error('SYNTHETIC_PUBLICATION_REJECTED')
      if(!planBelongsToPatient({id:livePlan.id!,fields:{'ID Cliente':[SIM_PATIENT_ID]}},id,planId))throw new Error('SYNTHETIC_PLAN_SCOPE_MISMATCH')
      archive.push({...livePlan})
      livePlan={...draft,id:planId,status:'Published'}
      draft={...draft,status:'Published'}
      return {ok:true,livePlan:{...livePlan},auditVerified:true}
    },
    portal(email=SIM_EMAIL,verified=true){
      if(!uniqueVerifiedPatient(email,verified,patient.id,[{id:patient.id,fields:{Email:SIM_EMAIL}}])) return null
      const measurements=consultations.map(c=>({date:c.fields['Fecha Consulta'],weightKg:c.fields['Peso (kg)'],type:c.fields['Tipo de Consulta']}))
      const cycleMeasurements=selectCycleMeasurements(measurements,livePlan.treatmentStart)
      return {name:SIM_NAME,livePlan:{...livePlan},history:measurements,cycleMeasurements,archives:archive.map(p=>({...p})),startingWeightKg:livePlan.startingWeightKg,currentWeightKg:cycleMeasurements.at(-1)?.weightKg??livePlan.currentWeightKg}
    }
  }
}
export type MariaPlanSimulation=ReturnType<typeof createMariaPlanSimulation>
