'use server'

import { revalidatePath } from 'next/cache'
import { clinicRuntimeMode, clinicWritesPaused } from '@/lib/clinic-runtime-policy'
import { consultationAdministration, preserveConsultationAudit } from '@/lib/clinic-consultation-admin-policy'
import { executeConsultationAdministration } from '@/lib/clinic-consultation-admin'
import { patientIsUnavailable } from '@/lib/clinic-patient-administration-policy'
import { updateConsulta, getConsultaById, getClienteById } from '@/lib/airtable'
import { requireCapability } from '@/lib/auth'

export async function updateConsultaRecord(
  consultaId: string,
  formData: FormData,
): Promise<void> {
  await requireCapability('consultations:write:any')
  if (clinicRuntimeMode()==='candidate' || clinicWritesPaused()) throw new Error('Preview de solo lectura.')
  if(!/^rec[A-Za-z0-9]{14}$/.test(consultaId)) throw new Error('Consulta no válida.')
  const record = await getConsultaById(consultaId)
  const patientId=record.fields['ID Cliente']?.[0]
  if(record.id!==consultaId || !patientId || consultationAdministration(record.fields['Notas del Terapeuta']).state!=='active') throw new Error('Consulta de solo lectura.')
  const patient=await getClienteById(patientId)
  if(patient.id!==patientId || patientIsUnavailable(patient) || (!Array.isArray(patient.fields.Consultas) || !patient.fields.Consultas.includes(consultaId))) throw new Error('Consulta de solo lectura.')

  function num(key: string): number | null {
    const v = parseFloat((formData.get(key) as string | null) ?? '')
    return isNaN(v) ? null : v
  }
  function int(key: string): number | null {
    const v = parseInt((formData.get(key) as string | null) ?? '')
    return isNaN(v) ? null : v
  }
  function str(key: string): string {
    return ((formData.get(key) as string | null) ?? '').trim()
  }

  const fields: Record<string, unknown> = {
    'Fecha Consulta':              str('fechaConsulta')    || null,
    'Tipo de Consulta':            str('tipoConsulta')     || null,
    'Peso (kg)':                   num('pesoKg'),
    '% Grasa Corporal':            num('grasaCorporal'),
    'Cintura (cm)':                num('cintura'),
    'Cadera (cm)':                 num('cadera'),
    'Brazos (cm)':                 num('brazos'),
    'Muslos (cm)':                 num('muslos'),
    'Pecho/Busto (cm)':            num('pecho'),
    'Cumplimiento Dieta (1-10)':   int('cumplimientoDieta'),
    'Cómo Se Siente (1-10)':       int('comoSeSiente'),
    'Nivel de Energía':            str('nivelEnergia')     || null,
    'Calidad de Sueño':            str('calidadSueno')     || null,
    '¿Ansiedad?':                  str('ansiedad')         || null,
    '¿Tuvo Hambre?':               str('tuvoHambre')       || null,
    'Recomendaciones al Cliente':  str('recomendaciones'),
    'Notas del Terapeuta':         preserveConsultationAudit(record.fields['Notas del Terapeuta'], str('notasSuplemento')),
    'Método de Pago':              str('metodoPago')       || null,
    'Monto Cobrado ($)':           num('montoCobrado'),
  }

  // Strip out undefined — Airtable accepts null (clear field) but not undefined
  for (const key of Object.keys(fields)) {
    if (fields[key] === undefined) delete fields[key]
  }

  await updateConsulta(consultaId, fields)
  revalidatePath('/my-aqslim')
  revalidatePath('/dashboard/'+patientId)
}


export async function changeConsultation(input: {patientId:string;consultationId:string;action:'weight'|'void'|'restore';fingerprint:string;reason?:string;weight?:string;unit?:'lb'|'kg';confirmation:string}) {
  const actor=await requireCapability('consultations:write:any')
  if(!actor.emailVerified) throw new Error('FORBIDDEN')
  const result=await executeConsultationAdministration({...input,actor:actor.email})
  revalidatePath('/dashboard/'+input.patientId)
  revalidatePath('/dashboard/consultas/'+input.consultationId)
  revalidatePath('/dashboard/'+input.patientId+'/reporte')
  revalidatePath('/my-aqslim')
  revalidatePath('/my-aqslim/progress')
  return result
}
