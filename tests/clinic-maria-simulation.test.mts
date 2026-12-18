import assert from 'node:assert/strict'
import test from 'node:test'
import { createMariaPlanSimulation, SIM_PATIENT_ID } from '../lib/clinic-maria-simulation.ts'
import { initializeClinicPlanDraft } from '../lib/clinic-plan-cycle.ts'
import { getClinicPlanReadiness } from '../lib/clinic-plan-readiness.ts'

test('re-start, draft review and publication share actual editor rules and conserve history',()=>{
 const sim=createMariaPlanSimulation('2026-12-17',190,'lb')
 const old=sim.portal()!
 assert.equal(old.livePlan.phase,'Jing')
 const data=sim.read(SIM_PATIENT_ID)
 const {draft}=initializeClinicPlanDraft(data)
 assert.equal(draft.treatmentStart,'2026-12-17')
 assert.equal(draft.phaseStart,'2026-12-17')
 assert.equal(draft.phaseWeek,1)
 assert.equal(Math.round(draft.startingWeightKg!*2.2046226218),190)
 assert.equal(draft.startingWeightKg,draft.currentWeightKg)
 assert.equal(getClinicPlanReadiness(draft).ready,true)
 const first=sim.save(SIM_PATIENT_ID,{...draft,phase:'Qi',planLabel:'Ensayo Qi',dietName:'Qi'},false).draft
 assert.equal(sim.portal()!.livePlan.phase,'Jing')
 assert.throws(()=>sim.publish(SIM_PATIENT_ID,first,'PUBLICAR PLAN PREVIEW'))
 const review=sim.save(SIM_PATIENT_ID,first,true).draft
 assert.equal(sim.portal()!.livePlan.phase,'Jing')
 assert.throws(()=>sim.publish(SIM_PATIENT_ID,first,'PUBLICAR PLAN PREVIEW'))
 assert.throws(()=>sim.publish(SIM_PATIENT_ID,review,'NO'))
 sim.publish(SIM_PATIENT_ID,review,'PUBLICAR PLAN PREVIEW')
 const after=sim.portal()!
 assert.equal(after.livePlan.phase,'Qi')
 assert.equal(Math.round(after.startingWeightKg!*2.2046226218),190)
 assert.equal(after.startingWeightKg,after.currentWeightKg)
 assert.equal(after.history.length,4)
 assert.equal(after.cycleMeasurements.length,1)
 assert.equal(after.archives.length,1)
 assert.equal(after.archives[0].phase,'Jing')
})
test('lab rejects other identities, zero weight and invalid dates',()=>{
 assert.throws(()=>createMariaPlanSimulation('2026-12-17',0,'lb'))
 assert.throws(()=>createMariaPlanSimulation('2026-02-30',190,'lb'))
 const sim=createMariaPlanSimulation('2026-12-17',190,'lb')
 assert.throws(()=>sim.read('actual-patient'))
 assert.equal(sim.portal('wrong@example.invalid'),null)
 assert.equal(sim.portal(undefined,false),null)
})
