import test from 'node:test'
import assert from 'node:assert/strict'
import { uniqueVerifiedPatient, clinicalCycleBaseline, isCycleStart, validWeight } from '../lib/clinic-patient-workflow.ts'
const match = {id:'patient',fields:{Email:'patient@example.test'}}
test('only verified unique matching account may bind',()=>{
 assert.equal(uniqueVerifiedPatient('PATIENT@example.test', true, 'patient',[match]),true)
 assert.equal(uniqueVerifiedPatient('admin@example.test', true, 'patient',[match]),false)
 assert.equal(uniqueVerifiedPatient('patient@example.test', false, 'patient',[match]),false)
 assert.equal(uniqueVerifiedPatient('patient@example.test', true, 'patient',[match,{...match,id:'duplicate'}]),false)
 assert.equal(uniqueVerifiedPatient('patient@example.test', true, 'other',[match]),false)
})
const visit=(id:string,date:string,type:string,weight?:number,patient='patient')=>({id,fields:{'ID Cliente':[patient],'Fecha Consulta':date,'Tipo de Consulta':type,'Peso (kg)':weight}})
test('restart sets a new baseline and retains source history',()=>{
 const history=[visit('1','2026-01-01','Cliente Nuevo',90),visit('2','2026-02-01','Cliente subsecuente',80),visit('3','2026-12-01','Cliente Re-Inicio',85),visit('4','2026-12-08','Cliente subsecuente',84),visit('5','2026-12-09','Cliente subsecuente',40,'other')]
 const b=clinicalCycleBaseline(history,'patient',154.323583526,'Lbs')!
 assert.equal(b.date,'2026-12-01'); assert.equal(b.startingWeightKg,85);assert.equal(b.currentWeightKg,84);assert.equal(Math.round(b.goalWeightKg!),70);assert.equal(history.length,5)
})
test('missing restart weight remains missing; do not borrow old weight',()=>{
 const b=clinicalCycleBaseline([visit('1','2026-01-01','Cliente Nuevo',90),visit('2','2026-12-01','Cliente Re-Inicio')],'patient')!
 assert.equal(b.startingWeightKg,null);assert.equal(b.currentWeightKg,null)
 assert.equal(isCycleStart('Cliente Re-Inicio'),true);assert.equal(validWeight(0),false);assert.equal(validWeight(Infinity),false)
})
