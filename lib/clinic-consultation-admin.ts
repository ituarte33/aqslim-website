import 'server-only'
import { createHash } from 'node:crypto'
import { getClienteById, getConsultaById, updateConsulta } from './airtable'
import { clinicRuntimeMode, clinicWritesPaused, assertClinicSourceWriteAllowed } from './clinic-runtime-policy'
import { patientIsUnavailable } from './clinic-patient-administration-policy'
import { consultationBelongsToPatient } from './patient-portal-policy'
import { consultationAdminNotes, consultationAdministration, consultationVoidBlockers, hasRecordedWeight } from './clinic-consultation-admin-policy'
import { clinicWeightInKg, normalizeClinicWeightEntry } from './clinic-weight-entry'

type Change = 'weight' | 'void' | 'restore'
const idOkay = (value:string) => /^rec[A-Za-z0-9]{14}$/.test(value)
function fingerprint(record:unknown) {
  return createHash('sha256').update(JSON.stringify(record)).digest('hex')
}

export async function reviewConsultationAdministration(patientId:string, consultationId:string) {
  if (!idOkay(patientId) || !idOkay(consultationId)) throw new Error('CONSULTATION_NOT_FOUND')
  const [patient,consultation] = await Promise.all([getClienteById(patientId),getConsultaById(consultationId)])
  if (patient.id!==patientId || consultation.id!==consultationId || !consultationBelongsToPatient(consultation,patientId)
    || (!Array.isArray(patient.fields.Consultas) || !patient.fields.Consultas.includes(consultationId))) throw new Error('CONSULTATION_SCOPE_MISMATCH')
  const admin=consultationAdministration(consultation.fields['Notas del Terapeuta'])
  return {patient,consultation,review:{
    patientId, consultationId, state:admin.state, date:String(consultation.fields['Fecha Consulta']??''),
    missingWeight:!hasRecordedWeight(consultation), voidBlockers:consultationVoidBlockers(consultation),
    history:admin.events,
    fingerprint:fingerprint(consultation),
    executionEnabled:clinicRuntimeMode()==='production' && !clinicWritesPaused() && !patientIsUnavailable(patient) && admin.state!=='invalid',
  }}
}
export async function executeConsultationAdministration(input:{patientId:string;consultationId:string;action:Change;fingerprint:string;actor:string;reason?:string;weight?:unknown;unit?:unknown;confirmation:string}) {
  if (clinicRuntimeMode()!=='production' || clinicWritesPaused()) throw new Error('CONSULTATION_READ_ONLY')
  assertClinicSourceWriteAllowed()
  const snapshot=await reviewConsultationAdministration(input.patientId,input.consultationId)
  if (!snapshot.review.executionEnabled) throw new Error('CONSULTATION_READ_ONLY')
  if(input.fingerprint!==snapshot.review.fingerprint) throw new Error('CONSULTATION_REVIEW_CHANGED')
  const expected={weight:'REGISTRAR PESO',void:'ANULAR CONSULTA',restore:'RESTAURAR CONSULTA'}[input.action]
  if(!expected || input.confirmation!==expected) throw new Error('CONSULTATION_CONFIRMATION_REQUIRED')
  let patch:Record<string,unknown>
  if(input.action==='weight') {
    if (snapshot.review.state!=='active'||!snapshot.review.missingWeight) throw new Error('CONSULTATION_STATE_CHANGED')
    const normalized=normalizeClinicWeightEntry(input.weight,input.unit)
    if(!normalized.ok) throw new Error('CONSULTATION_INVALID_WEIGHT')
    patch={'Peso (kg)':clinicWeightInKg(normalized.weight,normalized.unit)}
  } else {
    const reason=input.reason?.trim()??''
    if(reason.length<5||reason.length>1000) throw new Error('CONSULTATION_REASON_REQUIRED')
    patch={'Notas del Terapeuta':consultationAdminNotes(snapshot.consultation,{action:input.action,reason,actor:input.actor,at:new Date().toISOString()})}
  }
  const fresh=await reviewConsultationAdministration(input.patientId,input.consultationId)
  if (!fresh.review.executionEnabled || fresh.review.fingerprint!==snapshot.review.fingerprint) throw new Error('CONSULTATION_REVIEW_CHANGED')
  await updateConsulta(input.consultationId,patch)
  const verified=await reviewConsultationAdministration(input.patientId,input.consultationId)
  if(Object.entries(patch).some(([key,value])=>verified.consultation.fields[key]!==value)) throw new Error('CONSULTATION_VERIFY_FAILED')
  return {verified:true,review:verified.review}
}
