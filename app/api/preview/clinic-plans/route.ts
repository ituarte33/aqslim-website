import { clinicalCycleBaseline } from '@/lib/clinic-patient-workflow'
import { planBelongsToPatient } from '@/lib/patient-portal-policy'
import { patientIsUnavailable } from '@/lib/clinic-patient-administration-policy'
import { revalidatePath } from 'next/cache'
import { clinicPlanDraftKey, clinicUsesPreviewRecords, clinicRecordFilter } from '@/lib/clinic-runtime-policy'
import { assertClinicSourceWriteAllowed } from '@/lib/clinic-runtime-policy'
import { materialPlanRevision, planAttachments } from '@/lib/clinic-plan-materials'
import { saveClinicMaterialEvent } from '@/lib/clinic-plan-materials-store'
import { NextRequest, NextResponse } from 'next/server'
import { getActor } from '@/lib/auth'
import {
  PLAN_AQSLIM_FIELDS,
  createPlanForPatient,
  getClienteById,
  getClientes,
  getConsultasForPatient,
  getPlanById,
  updatePlan,
} from '@/lib/airtable'
import { isClinicRuntimeOperatorIdentity, isClinicRuntimeEnvironment, clinicRuntimeMode, clinicWritesPaused } from '@/lib/clinic-runtime-policy'
import { getClinicPlanReadiness } from '@/lib/clinic-plan-readiness'
import { normalizeClinicIsoDate } from '@/lib/clinic-date'
import { clinicWeightInKg, type ClinicWeightUnit } from '@/lib/clinic-weight-entry'

const TABLE_ID = 'tblSaxNRZxJLpsnIm'
const CONSULTATIONS_TABLE_ID = 'tbl0cTWsYqv4R5n3u'
const CONSULTATION_FIELDS = {
  PATIENT_ID: 'fld0XkzcSxuahpefr',
  CONSULTATION_AT: 'fldZR2iJwQaN7SXzi',
  CONSULTATION_DATE: 'fldrvTUQukYeqYtsi',
  WEIGHT: 'fldWZT9PKGJACROwu',
  WEIGHT_UNIT: 'fldocfmCBmCS0Unis',
} as const

const F = {
  KEY: 'fldveDoqvsLCaIX7F',
  PATIENT: 'fldbFbqo3aQk1nExc',
  PATIENT_ID: 'fldrVeUTIBCToRfi1',
  PATIENT_NAME: 'fldNPOaYtprtop6HM',
  STATUS: 'fldvlqK8R7M4qOyTe',
  LABEL: 'fldT4Uij0PLOEfZBd',
  TREATMENT_START: 'fldIWdTJmEB7Eg9UC',
  PHASE: 'fldMKSHDq2iZC3Y2X',
  PHASE_WEEK: 'fldeWJMD0LVuR0dj2',
  PHASE_START: 'fldoD7594cfTGXAgs',
  CALORIES: 'fldSRpejfqp8tfO0T',
  DIET: 'flddveVX3mKwDpyt7',
  INSTRUCTIONS: 'fld64qRy16w0lC5QD',
  TIER: 'fld9GiPmLnoie3RPa',
  CADENCE: 'fldqfbMc6U1a2fewW',
  START_WEIGHT: 'fld9JQJ5Xt7hvwHAZ',
  CURRENT_WEIGHT: 'fldWhxbUVzRxRlD9o',
  GOAL_WEIGHT: 'fld6mhu5sHh2b45iy',
  AUTHOR_EMAIL: 'fldkFf8B6XiSnTVw6',
  AUTHOR_LABEL: 'fld1lRysXgAjiSFoo',
  UPDATED_AT: 'fldkhxdO6i7bDyjtK',
  PREVIEW_ONLY: 'fldLkK8zopv1hBDzL',
} as const

function clinicEnvironment() {
  return {
    VERCEL_ENV: process.env.VERCEL_ENV,
    MYAQ_CLINIC_ENABLED: process.env.MYAQ_CLINIC_ENABLED, VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
  }
}

function baseUrl() {
  return `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/${TABLE_ID}`
}

function headers() {
  return { Authorization: `Bearer ${process.env.AIRTABLE_PAT}`, 'Content-Type': 'application/json' }
}

async function requireFounder() {
  const environment = clinicEnvironment()
  if (!isClinicRuntimeEnvironment(environment)) throw new Error('NOT_FOUND')
  const actor = await getActor()
  if (!actor) throw new Error('UNAUTHENTICATED')
  if (!isClinicRuntimeOperatorIdentity({ email: actor.email, emailVerified: actor.emailVerified, environment })) throw new Error('FORBIDDEN')
  return actor
}

function text(value: unknown, max = 4000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function numberOrNull(value: unknown) {
  if (value === '' || value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function escapeFormula(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

async function getLatestWeightSuggestion(patientId: string) {
  try {
    const params = new URLSearchParams({
      pageSize: '100',
      filterByFormula: clinicRecordFilter(patientId, 'Consultation Key'),
      returnFieldsByFieldId: 'true',
    })
    params.append('sort[0][field]', 'Consultation At')
    params.append('sort[0][direction]', 'desc')
    const url = `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/${CONSULTATIONS_TABLE_ID}?${params}`
    const response = await fetch(url, { headers: headers(), cache: 'no-store' })
    if (!response.ok) return null
    const data = await response.json()
    const record = (data.records ?? []).find((item: any) => {
      const weight = Number(item.fields?.[CONSULTATION_FIELDS.WEIGHT])
      const unit = item.fields?.[CONSULTATION_FIELDS.WEIGHT_UNIT]
      return Number.isFinite(weight) && weight > 0 && (unit === 'lb' || unit === 'kg')
    })
    if (!record) return null
    const weight = Number(record.fields[CONSULTATION_FIELDS.WEIGHT])
    const unit = record.fields[CONSULTATION_FIELDS.WEIGHT_UNIT] as ClinicWeightUnit
    return {
      weight,
      unit,
      weightKg: clinicWeightInKg(weight, unit),
      date: record.fields[CONSULTATION_FIELDS.CONSULTATION_DATE] ?? record.fields[CONSULTATION_FIELDS.CONSULTATION_AT] ?? null,
    }
  } catch {
    return null
  }
}

async function resolvePatient(request: NextRequest, body?: Record<string, unknown>) {
  const patientId = text(body?.patientId ?? request.nextUrl.searchParams.get('patientId'), 100)
  if (patientId.startsWith('rec')) return getClienteById(patientId)

  const patientName = text(body?.patientName ?? request.nextUrl.searchParams.get('patientName'), 250)
  const patientEmail = text(body?.patientEmail ?? request.nextUrl.searchParams.get('patientEmail'), 250).toLowerCase()
  const patientPhone = text(body?.patientPhone ?? request.nextUrl.searchParams.get('patientPhone'), 80)
  if (!patientName) return null

  const all = await getClientes()
  const sameName = all.filter(patient => String(patient.fields['Nombre Completo'] ?? '').trim() === patientName)
  if (sameName.length === 0) return null
  if (sameName.length === 1) return sameName[0]

  if (patientEmail) {
    const byEmail = sameName.filter(patient => String(patient.fields['Email'] ?? '').trim().toLowerCase() === patientEmail)
    if (byEmail.length === 1) return byEmail[0]
  }

  if (patientPhone) {
    const normalized = patientPhone.replace(/\D/g, '')
    const byPhone = sameName.filter(patient => String(patient.fields['Teléfono'] ?? '').replace(/\D/g, '') === normalized)
    if (byPhone.length === 1) return byPhone[0]
  }

  return null
}

function draftInScope(record: any, patientId: string) {
  const f = record?.fields ?? {}
  return f[F.KEY] === clinicPlanDraftKey(patientId) && f[F.PATIENT_ID] === patientId
    && Array.isArray(f[F.PATIENT]) && f[F.PATIENT].includes(patientId)
    && (clinicUsesPreviewRecords() ? f[F.PREVIEW_ONLY] === true : f[F.PREVIEW_ONLY] !== true)
}

function mapDraft(record: any) {
  const f = record?.fields ?? {}
  return {
    id: record?.id ?? '',
    status: f[F.STATUS] ?? 'Draft',
    planLabel: f[F.LABEL] ?? '',
    treatmentStart: f[F.TREATMENT_START] ?? '',
    phase: f[F.PHASE] ?? 'Sin fase',
    phaseWeek: f[F.PHASE_WEEK] ?? null,
    phaseStart: f[F.PHASE_START] ?? '',
    calorieTarget: f[F.CALORIES] ?? null,
    dietName: f[F.DIET] ?? '',
    specialInstructions: f[F.INSTRUCTIONS] ?? '',
    kenkhoTier: f[F.TIER] ?? 'Clinic',
    visitCadenceDays: f[F.CADENCE] ?? null,
    startingWeightKg: f[F.START_WEIGHT] ?? null,
    currentWeightKg: f[F.CURRENT_WEIGHT] ?? null,
    goalWeightKg: f[F.GOAL_WEIGHT] ?? null,
    updatedAt: f[F.UPDATED_AT] ?? null,
  }
}

function mapLivePlan(plan: any) {
  const f = plan?.fields ?? {}
  return {
    id: plan?.id ?? '',
    planLabel: f['Notas del Plan'] ?? '',
    treatmentStart: f['Fecha Inicio Tratamiento'] ?? '',
    phase: f['Fase Actual'] ?? 'Sin fase',
    phaseWeek: f['Semana en Fase Actual'] ?? null,
    phaseStart: f['Fecha Inicio Fase Actual'] ?? '',
    calorieTarget: f['Calorías Objetivo'] ?? null,
    dietName: f['Dieta en Nutrimind'] ?? '',
    specialInstructions: f['Instrucciones Especiales'] ?? '',
    kenkhoTier: f['Nivel Kenkho Path'] ?? 'Clinic',
    startingWeightKg: f['Peso Inicio (kg)'] ?? null,
    currentWeightKg: f['Peso Actual (kg)'] ?? null,
    goalWeightKg: f['Peso Meta (kg)'] ?? null,
  }
}

const PUBLISHED_PLAN_FIELDS = [
  'planLabel', 'treatmentStart', 'phase', 'phaseWeek', 'phaseStart', 'calorieTarget',
  'dietName', 'specialInstructions', 'kenkhoTier', 'startingWeightKg', 'currentWeightKg',
  'goalWeightKg',
] as const

function publishedPlanMatches(draft: ReturnType<typeof mapDraft>, livePlan: ReturnType<typeof mapLivePlan>) {
  return PUBLISHED_PLAN_FIELDS.every(field => (draft[field] ?? '') === (livePlan[field] ?? ''))
}

function livePlanFields(draft: ReturnType<typeof mapDraft>, patientName: string) {
  return {
    [PLAN_AQSLIM_FIELDS.PATIENT_NAME]: patientName,
    [PLAN_AQSLIM_FIELDS.PLAN_LABEL]: draft.planLabel,
    [PLAN_AQSLIM_FIELDS.TREATMENT_START]: draft.treatmentStart || null,
    [PLAN_AQSLIM_FIELDS.PHASE]: draft.phase,
    [PLAN_AQSLIM_FIELDS.WEEK]: draft.phaseWeek,
    [PLAN_AQSLIM_FIELDS.PHASE_START]: draft.phaseStart || null,
    [PLAN_AQSLIM_FIELDS.CALORIE_TARGET]: draft.calorieTarget,
    [PLAN_AQSLIM_FIELDS.NUTRIMIND_DIET]: draft.dietName,
    [PLAN_AQSLIM_FIELDS.SPECIAL_INSTRUCTIONS]: draft.specialInstructions,
    [PLAN_AQSLIM_FIELDS.KENKHO_TIER]: draft.kenkhoTier === 'Clinic' ? null : draft.kenkhoTier,
    [PLAN_AQSLIM_FIELDS.STARTING_WEIGHT_KG]: draft.startingWeightKg,
    [PLAN_AQSLIM_FIELDS.CURRENT_WEIGHT_KG]: draft.currentWeightKg,
    [PLAN_AQSLIM_FIELDS.GOAL_WEIGHT_KG]: draft.goalWeightKg,
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireFounder()
    const patient = await resolvePatient(request)
    if (!patient) return NextResponse.json({ ok: false, error: 'patient_not_found_or_ambiguous' }, { status: 404 })

    const key = clinicPlanDraftKey(patient.id)
    const params = new URLSearchParams({
      maxRecords: '1',
      filterByFormula: `{Plan Key} = "${escapeFormula(key)}"`,
      returnFieldsByFieldId: 'true',
    })
    const livePlanIds = patient.fields['Plan AQSLIM']
    const livePlanId = Array.isArray(livePlanIds) && livePlanIds[0] ? String(livePlanIds[0]) : null
    const [response, livePlan, latestWeight, consultations] = await Promise.all([
      fetch(`${baseUrl()}?${params}`, { headers: headers(), cache: 'no-store' }),
      livePlanId ? getPlanById(livePlanId).then(plan => planBelongsToPatient(plan, patient.id, livePlanId) ? mapLivePlan(plan) : null).catch(() => null) : Promise.resolve(null),
      getLatestWeightSuggestion(patient.id),
      getConsultasForPatient(patient),
    ])
    if (!response.ok) return NextResponse.json({ ok: false, error: 'draft_load_failed' }, { status: 500 })
    const data = await response.json()
    const draftRecord = data.records?.[0] ?? null

    return NextResponse.json({
      ok: true,
      readOnly: clinicRuntimeMode() === 'candidate' || clinicWritesPaused() || patientIsUnavailable(patient),
      patient: { id: patient.id, name: patient.fields['Nombre Completo'] ?? 'Paciente' },
      draft: draftRecord && draftInScope(draftRecord, patient.id) ? mapDraft(draftRecord) : null,
      livePlan,
      latestWeight,
      cycleBaseline: clinicalCycleBaseline(consultations, patient.id, patient.fields['Peso Meta'], patient.fields['Unidad de Peso']),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'FORBIDDEN'
    const status = message === 'CLINIC_CANDIDATE_READ_ONLY' ? 409 : message === 'NOT_FOUND' ? 404 : message === 'UNAUTHENTICATED' ? 401 : 403
    return NextResponse.json({ ok: false }, { status })
  }
}

export async function POST(request: NextRequest) {
  try {
    assertClinicSourceWriteAllowed()
    if (request.headers.get('origin') !== request.nextUrl.origin) return NextResponse.json({ ok: false }, { status: 403 })
    const actor = await requireFounder()
    const body = await request.json() as Record<string, unknown>
    const patient = await resolvePatient(request, body)
    if (!patient) return NextResponse.json({ ok: false, error: 'patient_not_found_or_ambiguous' }, { status: 404 })
    if (patientIsUnavailable(patient)) return NextResponse.json({ ok: false, error: 'patient_unavailable' }, { status: 409 })

    const allowedPhases = ['Jing', 'Qi', 'Xue', 'Yang Sheng', 'Sin fase']
    const allowedTiers = ['Clinic', 'Start', 'Plus', 'Elite']
    const allowedStatuses = ['Draft', 'Ready for Review']
    const phase = allowedPhases.includes(String(body.phase)) ? String(body.phase) : 'Sin fase'
    const tier = allowedTiers.includes(String(body.kenkhoTier)) ? String(body.kenkhoTier) : 'Clinic'
    const status = allowedStatuses.includes(String(body.status)) ? String(body.status) : 'Draft'
    const readiness = getClinicPlanReadiness({
      planLabel: text(body.planLabel, 300),
      treatmentStart: text(body.treatmentStart, 20),
      phase,
      phaseWeek: numberOrNull(body.phaseWeek),
      phaseStart: text(body.phaseStart, 20),
      calorieTarget: numberOrNull(body.calorieTarget),
      dietName: text(body.dietName, 4000),
      specialInstructions: text(body.specialInstructions, 8000),
      kenkhoTier: tier,
      visitCadenceDays: numberOrNull(body.visitCadenceDays),
      startingWeightKg: numberOrNull(body.startingWeightKg),
      currentWeightKg: numberOrNull(body.currentWeightKg),
      goalWeightKg: numberOrNull(body.goalWeightKg),
    })
    if (status === 'Ready for Review' && !readiness.ready) {
      return NextResponse.json({
        ok: false,
        error: 'plan_not_ready',
        missing: readiness.checks.filter(check => !check.passed).map(check => check.key),
      }, { status: 400 })
    }
    const now = new Date().toISOString()
    const key = clinicPlanDraftKey(patient.id)

    const fields: Record<string, unknown> = {
      [F.KEY]: key,
      [F.PATIENT]: [patient.id],
      [F.PATIENT_ID]: patient.id,
      [F.PATIENT_NAME]: String(patient.fields['Nombre Completo'] ?? 'Paciente'),
      [F.STATUS]: status,
      [F.PHASE]: phase,
      [F.TIER]: tier,
      [F.AUTHOR_EMAIL]: actor.email,
      [F.AUTHOR_LABEL]: 'Rom / Founder',
      [F.UPDATED_AT]: now,
      [F.PREVIEW_ONLY]: clinicUsesPreviewRecords(),
    }

    const stringFields: Array<[string, unknown, number]> = [
      [F.LABEL, body.planLabel, 300],
      [F.DIET, body.dietName, 4000],
      [F.INSTRUCTIONS, body.specialInstructions, 8000],
    ]
    for (const [field, value, max] of stringFields) {
      const clean = text(value, max)
      fields[field] = clean
    }

    const dateFields: Array<[string, unknown]> = [[F.TREATMENT_START, body.treatmentStart], [F.PHASE_START, body.phaseStart]]
    for (const [field, value] of dateFields) {
      const clean = text(value, 20)
      const normalized = clean ? normalizeClinicIsoDate(clean) : null
      if (clean && !normalized) return NextResponse.json({ ok: false, error: 'invalid_plan_date' }, { status: 400 })
      fields[field] = normalized
    }

    const numberFields: Array<[string, unknown]> = [
      [F.PHASE_WEEK, body.phaseWeek],
      [F.CALORIES, body.calorieTarget],
      [F.CADENCE, body.visitCadenceDays],
      [F.START_WEIGHT, body.startingWeightKg],
      [F.CURRENT_WEIGHT, body.currentWeightKg],
      [F.GOAL_WEIGHT, body.goalWeightKg],
    ]
    for (const [field, value] of numberFields) {
      const n = numberOrNull(value)
      fields[field] = n
    }

    const params = new URLSearchParams({
      maxRecords: '1',
      filterByFormula: `{Plan Key} = "${escapeFormula(key)}"`,
      returnFieldsByFieldId: 'true',
    })
    const existingResponse = await fetch(`${baseUrl()}?${params}`, { headers: headers(), cache: 'no-store' })
    if (!existingResponse.ok) return NextResponse.json({ ok: false, error: 'lookup_failed' }, { status: 500 })
    const existingData = await existingResponse.json()
    const existing = existingData.records?.[0]
    if (existing && !draftInScope(existing, patient.id)) return NextResponse.json({ ok: false, error: 'draft_scope_mismatch' }, { status: 409 })

    const response = await fetch(`${baseUrl()}?returnFieldsByFieldId=true`, {
      method: existing ? 'PATCH' : 'POST',
      headers: headers(),
      cache: 'no-store',
      body: JSON.stringify(existing
        ? { records: [{ id: existing.id, fields }], typecast: true }
        : { records: [{ fields }], typecast: true }),
    })
    if (!response.ok) {
      console.error('clinic_plan_save_failed', { status: response.status, updating: Boolean(existing) })
      return NextResponse.json({ ok: false, error: 'save_failed' }, { status: 500 })
    }
    const saved = await response.json()
    const savedRecord = saved.records?.[0]
    if (!savedRecord?.id) {
      console.error('clinic_plan_verify_failed', { reason: 'missing_record' })
      return NextResponse.json({ ok: false, error: 'verify_failed' }, { status: 500 })
    }

    const verifyResponse = await fetch(`${baseUrl()}/${savedRecord.id}?returnFieldsByFieldId=true`, {
      headers: headers(),
      cache: 'no-store',
    })
    if (!verifyResponse.ok) {
      console.error('clinic_plan_verify_failed', { status: verifyResponse.status })
      return NextResponse.json({ ok: false, error: 'verify_failed' }, { status: 500 })
    }
    const verified = await verifyResponse.json()
    if (verified.fields?.[F.KEY] !== key || verified.fields?.[F.PATIENT_ID] !== patient.id) {
      console.error('clinic_plan_verify_failed', { reason: 'identity_mismatch' })
      return NextResponse.json({ ok: false, error: 'verify_failed' }, { status: 500 })
    }
    return NextResponse.json({ ok: true, draft: mapDraft(verified) })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'FORBIDDEN'
    const status = message === 'CLINIC_CANDIDATE_READ_ONLY' ? 409 : message === 'NOT_FOUND' ? 404 : message === 'UNAUTHENTICATED' ? 401 : 403
    return NextResponse.json({ ok: false }, { status })
  }
}

export async function PUT(request: NextRequest) {
  try {
    assertClinicSourceWriteAllowed()
    if (request.headers.get('origin') !== request.nextUrl.origin) return NextResponse.json({ ok: false }, { status: 403 })
    const actor = await requireFounder()
    const body = await request.json() as Record<string, unknown>
    if (body.confirmation !== 'PUBLICAR PLAN PREVIEW') {
      return NextResponse.json({ ok: false, error: 'publication_confirmation_required' }, { status: 400 })
    }

    const patient = await resolvePatient(request, body)
    if (!patient) return NextResponse.json({ ok: false, error: 'patient_not_found_or_ambiguous' }, { status: 404 })

    const key = clinicPlanDraftKey(patient.id)
    const params = new URLSearchParams({
      maxRecords: '1',
      filterByFormula: `{Plan Key} = "${escapeFormula(key)}"`,
      returnFieldsByFieldId: 'true',
    })
    const draftResponse = await fetch(`${baseUrl()}?${params}`, { headers: headers(), cache: 'no-store' })
    if (!draftResponse.ok) return NextResponse.json({ ok: false, error: 'draft_load_failed' }, { status: 500 })
    const draftData = await draftResponse.json()
    const draftRecord = draftData.records?.[0]
    if (!draftRecord || !draftInScope(draftRecord, patient.id)) return NextResponse.json({ ok: false, error: 'draft_not_found' }, { status: 404 })

    const draft = mapDraft(draftRecord)
    if (patientIsUnavailable(patient)) return NextResponse.json({ ok: false, error: 'patient_unavailable' }, { status: 409 })
    if ((body.expectedDraftId !== undefined && body.expectedDraftId !== draft.id)
      || (body.expectedDraftUpdatedAt !== undefined && body.expectedDraftUpdatedAt !== draft.updatedAt)) {
      return NextResponse.json({ ok: false, error: 'draft_changed_since_review' }, { status: 409 })
    }
    if (draft.status !== 'Ready for Review') {
      return NextResponse.json({ ok: false, error: 'plan_not_ready_for_publication' }, { status: 409 })
    }
    const readiness = getClinicPlanReadiness(draft)
    if (!readiness.ready) {
      return NextResponse.json({
        ok: false,
        error: 'plan_not_ready',
        missing: readiness.checks.filter(check => !check.passed).map(check => check.key),
      }, { status: 400 })
    }

    const patientName = String(patient.fields['Nombre Completo'] ?? 'Paciente')
    const linkedPlanIds = patient.fields['Plan AQSLIM']
    const linkedPlanId = Array.isArray(linkedPlanIds) && linkedPlanIds[0] ? String(linkedPlanIds[0]) : null
    const fields = livePlanFields(draft, patientName)
    if (linkedPlanId) {
      const previous = await getPlanById(linkedPlanId)
      if (!planBelongsToPatient(previous, patient.id, linkedPlanId)) return NextResponse.json({ ok: false, error: 'plan_scope_mismatch' }, { status: 409 })
      const nextRevision = materialPlanRevision({ id: previous.id, fields: {
        'Notas del Plan': draft.planLabel, 'Dieta en Nutrimind': draft.dietName,
        'Fase Actual': draft.phase, 'Fecha Inicio Tratamiento': draft.treatmentStart,
        'Fecha Inicio Fase Actual': draft.phaseStart, 'Instrucciones Especiales': draft.specialInstructions,
        'Calorías Objetivo': draft.calorieTarget ?? '',
      } })
      // Archive and verify before replacing a plan. A failed archive aborts publication.
      if (nextRevision !== materialPlanRevision(previous)) await saveClinicMaterialEvent(patient.id, {
        kind: 'clinic-plan-materials-v1', action: 'archive', planId: previous.id,
        revision: materialPlanRevision(previous), at: new Date().toISOString(),
        label: String(previous.fields['Notas del Plan'] ?? previous.fields['Dieta en Nutrimind'] ?? 'Plan anterior'),
        attachments: planAttachments(previous), planFields: previous.fields,
      }, actor.email)
    }
    const published = linkedPlanId
      ? await updatePlan(linkedPlanId, fields, { typecast: true })
      : await createPlanForPatient(patient.id, fields, { typecast: true })

    const verifiedPlanRecord = await getPlanById(published.id)
    const verifiedLivePlan = mapLivePlan(verifiedPlanRecord)
    if (!planBelongsToPatient(verifiedPlanRecord, patient.id, published.id) || !publishedPlanMatches(draft, verifiedLivePlan)) {
      console.error('clinic_plan_publication_verify_failed', { reason: 'field_mismatch', updating: Boolean(linkedPlanId) })
      return NextResponse.json({ ok: false, error: 'publication_verify_failed' }, { status: 500 })
    }

    if (!linkedPlanId) {
      const verifiedPatient = await getClienteById(patient.id)
      const verifiedLinks = verifiedPatient.fields['Plan AQSLIM']
      if (!Array.isArray(verifiedLinks) || !verifiedLinks.includes(published.id)) {
        console.error('clinic_plan_publication_verify_failed', { reason: 'patient_link_missing' })
        return NextResponse.json({ ok: false, error: 'publication_verify_failed' }, { status: 500 })
      }
    }

    revalidatePath('/my-aqslim')
    revalidatePath('/my-aqslim/plan')
    revalidatePath('/my-aqslim/materials')
    const publishedAt = new Date().toISOString()
    const auditResponse = await fetch(`${baseUrl()}/${draftRecord.id}?returnFieldsByFieldId=true`, {
      method: 'PATCH',
      headers: headers(),
      cache: 'no-store',
      body: JSON.stringify({
        fields: {
          [F.STATUS]: 'Published',
          [F.AUTHOR_EMAIL]: actor.email,
          [F.AUTHOR_LABEL]: 'Rom / Founder',
          [F.UPDATED_AT]: publishedAt,
        },
        typecast: true,
      }),
    })
    if (!auditResponse.ok) {
      console.error('clinic_plan_publication_audit_failed', { status: auditResponse.status })
      return NextResponse.json({ ok: true, livePlan: verifiedLivePlan, auditVerified: false })
    }
    const auditReadbackResponse = await fetch(`${baseUrl()}/${draftRecord.id}?returnFieldsByFieldId=true`, {
      headers: headers(),
      cache: 'no-store',
    })
    if (!auditReadbackResponse.ok) {
      console.error('clinic_plan_publication_audit_failed', { reason: 'readback_failed' })
      return NextResponse.json({ ok: true, livePlan: verifiedLivePlan, auditVerified: false })
    }
    const auditedDraft = await auditReadbackResponse.json()
    if (auditedDraft.fields?.[F.STATUS] !== 'Published') {
      console.error('clinic_plan_publication_audit_failed', { reason: 'status_mismatch' })
      return NextResponse.json({ ok: true, livePlan: verifiedLivePlan, auditVerified: false })
    }

    return NextResponse.json({
      ok: true,
      livePlan: verifiedLivePlan,
      draft: mapDraft(auditedDraft),
      auditVerified: true,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'FORBIDDEN'
    if (!['NOT_FOUND', 'UNAUTHENTICATED', 'FORBIDDEN'].includes(message)) {
      console.error('clinic_plan_publication_failed', { reason: message })
    }
    const status = message === 'CLINIC_CANDIDATE_READ_ONLY' ? 409 : message === 'NOT_FOUND' ? 404 : message === 'UNAUTHENTICATED' ? 401 : message === 'FORBIDDEN' ? 403 : 500
    return NextResponse.json({ ok: false, error: status === 500 ? 'publication_failed' : undefined }, { status })
  }
}

