'use server'

import {
  createConsulta, updateCliente, CLIENTES_FIELDS,
  getConsultasForPatient, getCuestionariosForPatient,
  type Consulta, type CuestionarioSintoma,
} from '@/lib/airtable'
import { requireCapability } from '@/lib/auth'
import { businessDateTimeToUtc } from '@/lib/business-time'
import { clinicWritesPaused, clinicRuntimeMode } from '@/lib/clinic-runtime-policy'
import { updateAccessAfterCompletedConsultation } from '@/lib/clinic-access-after-consultation'
import { patientIsUnavailable } from '@/lib/clinic-patient-administration-policy'
import { getClienteById } from '@/lib/airtable'

export async function fetchPatientConsultations(patientId: string): Promise<Consulta[]> {
  await requireCapability('consultations:read:any')
  if (!/^rec[A-Za-z0-9]{14}$/.test(patientId)) return []
  return getConsultasForPatient(await getClienteById(patientId))
}

export async function fetchPatientCuestionarios(patientId: string): Promise<CuestionarioSintoma[]> {
  await requireCapability('consultations:read:any')
  if (!/^rec[A-Za-z0-9]{14}$/.test(patientId)) return []
  return getCuestionariosForPatient(await getClienteById(patientId))
}

export async function saveConsultaSubsecuente(formData: FormData): Promise<{ id: string; warnings: string[] }> {
  const actor = await requireCapability('consultations:write:any')
  if (clinicRuntimeMode() === 'candidate' || clinicWritesPaused()) throw new Error('CLINIC_WRITES_PAUSED')

  const clienteRecordId = (formData.get('clienteRecordId') as string).trim()
  const patient = await getClienteById(clienteRecordId)
  if (!patient || patientIsUnavailable(patient)) throw new Error('PATIENT_ARCHIVED')
  const fechaConsulta   = (formData.get('fechaConsulta')   as string).trim()
  const nivelEnergia    = (formData.get('nivelEnergia')    as string | null) ?? ''
  const calidadSueno    = (formData.get('calidadSueno')    as string | null) ?? ''
  const recomendaciones = (formData.get('recomendaciones') as string | null)?.trim() ?? ''
  const proximaCita     = (formData.get('proximaCita')     as string | null)?.trim() ?? ''
  const metodoPago      = (formData.get('metodoPago')      as string | null)?.trim() ?? ''

  function num(key: string): number | undefined {
    const v = parseFloat((formData.get(key) as string | null) ?? '')
    return isNaN(v) ? undefined : v
  }
  function int(key: string): number | undefined {
    const v = parseInt((formData.get(key) as string | null) ?? '')
    return isNaN(v) ? undefined : v
  }

  const tipoConsulta     = (formData.get('tipoConsulta')     as string | null)?.trim() || 'Cliente subsecuente'
  const responsableReactivacion = (formData.get('responsableReactivacion') as string | null)?.trim() ?? ''
  const notasSuplemento  = (formData.get('notasSuplemento')  as string | null)?.trim() ?? ''

  const fields: Record<string, unknown> = {
    'ID Cliente':       [clienteRecordId],
    'Fecha Consulta':   fechaConsulta,
    'Tipo de Consulta': tipoConsulta,
  }

  if (notasSuplemento) fields['Notas del Terapeuta'] = notasSuplemento
  if (responsableReactivacion) fields['Responsable de Reactivación'] = responsableReactivacion

  const peso             = num('pesoKg')
  if ((tipoConsulta === 'Cliente Nuevo' || tipoConsulta === 'Cliente Re-Inicio') && (peso === undefined || !Number.isFinite(peso) || peso <= 0)) throw new Error('INITIAL_MEASURED_WEIGHT_REQUIRED')
  if (peso !== undefined && (!Number.isFinite(peso) || peso <= 0)) throw new Error('INVALID_WEIGHT')
  const grasaCorporal    = num('grasaCorporal')
  const cintura          = num('cintura')
  const cadera           = num('cadera')
  const brazos           = num('brazos')
  const muslos           = num('muslos')
  const pecho            = num('pecho')
  const cumplimiento     = int('cumplimientoDieta')
  const comoSeSiente     = int('comoSeSiente')
  const montoCobrado     = num('montoCobrado')
  const consultaCobrado  = num('consultaCobrado')
  const suplementoCobrado = num('suplementoCobrado')
  const envioCobrado     = num('envioCobrado')

  if (peso            !== undefined) fields['Peso (kg)']               = peso
  if (grasaCorporal   !== undefined) fields['% Grasa Corporal']        = grasaCorporal
  if (cintura         !== undefined) fields['Cintura (cm)']            = cintura
  if (cadera          !== undefined) fields['Cadera (cm)']             = cadera
  if (brazos          !== undefined) fields['Brazos (cm)']             = brazos
  if (muslos          !== undefined) fields['Muslos (cm)']             = muslos
  if (pecho           !== undefined) fields['Pecho/Busto (cm)']        = pecho
  if (cumplimiento    !== undefined) fields['Cumplimiento Dieta (1-10)'] = cumplimiento
  if (comoSeSiente    !== undefined) fields['Cómo Se Siente (1-10)']   = comoSeSiente
  if (montoCobrado    !== undefined) fields['Monto Cobrado ($)']        = montoCobrado
  if (consultaCobrado !== undefined) fields['Consulta Cobrado ($)'] = consultaCobrado
  if (suplementoCobrado !== undefined) fields['Suplemento(s) Cobrado ($)'] = suplementoCobrado
  if (envioCobrado !== undefined) fields['Envio (Shipping) Cobrado ($)'] = envioCobrado
  const ansiedad   = (formData.get('ansiedad')   as string | null) ?? ''
  const tuvoHambre = (formData.get('tuvoHambre') as string | null) ?? ''
  if (ansiedad)    fields['¿Ansiedad?']               = ansiedad
  if (tuvoHambre)  fields['¿Tuvo Hambre?']            = tuvoHambre
  if (nivelEnergia)    fields['Nivel de Energía']           = nivelEnergia
  if (calidadSueno)    fields['Calidad de Sueño']           = calidadSueno
  if (recomendaciones) fields['Recomendaciones al Cliente'] = recomendaciones
  if (metodoPago)      fields['Método de Pago']             = metodoPago

  // Consultation is the clinical source of truth. P4 entitlement provisioning runs only
  // after this write succeeds, never before it.
  const nextAppointmentAt = proximaCita ? businessDateTimeToUtc(proximaCita) : null
  const consulta = await createConsulta(fields)
  const warnings: string[] = []

  try {
    const provisioning = await updateAccessAfterCompletedConsultation({
      patientRecordId: clienteRecordId,
      consultationId: consulta.id,
      actorEmail: actor.email,
      visitType: tipoConsulta,
      visitDate: fechaConsulta,
    })
    console.info('[p4-entitlement-provisioning]', {
      consultationId: consulta.id,
      patientRecordId: clienteRecordId,
      visitType: tipoConsulta,
      action: provisioning.action,
      write: provisioning.write,
      reason: provisioning.reason,
    })
  } catch (error) {
    warnings.push('La consulta quedó guardada. El acceso a My AQSLIM requiere revisión; no vuelvas a guardar esta consulta.')
    // Do not turn a successfully committed consultation into a false save failure.
    // Access recovery is separate from the already committed clinical visit.
    console.error('[p4-entitlement-provisioning] failed_after_consultation_commit', {
      consultationId: consulta.id,
      patientRecordId: clienteRecordId,
      visitType: tipoConsulta,
      error: error instanceof Error ? error.message : 'unknown',
    })
  }

  // A failure here must not invite a second clinical write.
  if (nextAppointmentAt) {
    try {
      await updateCliente(clienteRecordId, { [CLIENTES_FIELDS.PROXIMA_CITA]: nextAppointmentAt })
    } catch {
      warnings.push('La consulta quedó guardada, pero no se actualizó la próxima cita. Revisa la cita en el expediente; no vuelvas a guardar esta consulta.')
    }
  }

  return { id: consulta.id, warnings }
}
