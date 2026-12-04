import { clinicRecordFilter, clinicRecordKey, clinicRecordInScope, clinicUsesPreviewRecords } from '@/lib/clinic-runtime-policy'
import { assertClinicSourceWriteAllowed } from '@/lib/clinic-runtime-policy'
import { decodeClinicMaterialEvent } from '@/lib/clinic-plan-materials'
import { decodeClinicFast36 } from '@/lib/clinic-fast36'
import { NextRequest, NextResponse } from 'next/server'
import { getActor } from '@/lib/auth'
import { getClienteById } from '@/lib/airtable'
import { isClinicRuntimeOperatorIdentity, isClinicRuntimeEnvironment } from '@/lib/clinic-runtime-policy'
import { normalizeClinicIsoDate } from '@/lib/clinic-date'
import {
  CLINIC_FOLLOWUP_PRIORITIES,
  CLINIC_FOLLOWUP_STATUSES,
  clinicFollowupIsPending,
  decodeClinicFollowup,
  encodeClinicFollowup,
  type ClinicFollowupPriority,
  type ClinicFollowupStatus,
} from '@/lib/clinic-followup'
import {
  CLINIC_MESSAGE_CHANNELS,
  CLINIC_MESSAGE_PURPOSES,
  CLINIC_MESSAGE_STATUSES,
  decodeClinicMessageDraft,
  encodeClinicMessageDraft,
  type ClinicMessageChannel,
  type ClinicMessagePurpose,
  type ClinicMessageStatus,
} from '@/lib/clinic-message-draft'

const PREVIEW_TABLE_ID = 'tbljMLa7RCRzBYZBI'
const PRODUCTION_TABLE_ID = 'tbl3Hx9i16I4whA4B'

const PREVIEW_FIELDS = {
  NOTE_KEY: 'fldRePC6iOWS18huz',
  PATIENT: 'fldelIlWTfLuMEqfQ',
  PATIENT_ID: 'fldbQwEqdKsNFn3Ke',
  PATIENT_NAME: 'fldAgbqZ05ALdEfdw',
  NOTE_AT: 'fldlHBasIVIsc9O02',
  AUTHOR_EMAIL: 'fldDXLZpA5kyN4zdJ',
  AUTHOR_LABEL: 'fldR7Pwa37N8UTIFC',
  NOTE_TYPE: 'fldRU6tGS0VkbkpU2',
  NOTE: 'fldsYW351kG68jXLk',
  FOLLOWUP_REQUIRED: 'fldSOqa1HxxknVHI8',
  FOLLOWUP_DATE: 'fldTQzMaWddrG77cI',
  PREVIEW_ONLY: 'fldXhnn0sn0z3XMSX',
} as const

const PRODUCTION_FIELDS = {
  NOTE_KEY: 'fldsOPYMqQ85cQTQv',
  PATIENT: 'fldxX5aCTzzl4HeS1',
  PATIENT_ID: 'fldWThDBAYvNOHbJZ',
  PATIENT_NAME: 'fldYs996yCq02KjAO',
  NOTE_AT: 'fld98xtlGoZ3xmbyB',
  AUTHOR_EMAIL: 'fldjCJhhDH7CcLDta',
  AUTHOR_LABEL: 'fldfwu4KDgNOpXRoD',
  NOTE_TYPE: 'fldlnABHjVHZaKH6d',
  NOTE: 'fldJWmF7g63ooM8zT',
  FOLLOWUP_REQUIRED: 'fldE02x3gOJxg3ixy',
  FOLLOWUP_DATE: 'fldd27ANQN6xL9bJm',
  PREVIEW_ONLY: 'flddqBm5AxBaXZSpU',
  VISIBILITY: 'fldKZIO51HKtOBDCK',
} as const

type ClinicNoteFieldMap = { [K in keyof typeof PREVIEW_FIELDS]: string } & { VISIBILITY?: string }
function activeTableId() { return clinicUsesPreviewRecords() ? PREVIEW_TABLE_ID : PRODUCTION_TABLE_ID }
function activeFields(): ClinicNoteFieldMap { return clinicUsesPreviewRecords() ? PREVIEW_FIELDS : PRODUCTION_FIELDS }

function clinicEnvironment() {
  return {
    VERCEL_ENV: process.env.VERCEL_ENV,
    MYAQ_CLINIC_ENABLED: process.env.MYAQ_CLINIC_ENABLED, VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
  }
}

function baseUrl() {
  return `https://api.airtable.com/v0/${process.env.AIRTABLE_BASE_ID}/${activeTableId()}`
}

function headers() {
  return {
    Authorization: `Bearer ${process.env.AIRTABLE_PAT}`,
    'Content-Type': 'application/json',
  }
}

async function requireFounder() {
  const environment = clinicEnvironment()
  if (!isClinicRuntimeEnvironment(environment)) throw new Error('NOT_FOUND')
  const actor = await getActor()
  if (!actor) throw new Error('UNAUTHENTICATED')
  if (!isClinicRuntimeOperatorIdentity({ email: actor.email, emailVerified: actor.emailVerified, environment })) throw new Error('FORBIDDEN')
  return actor
}

function safeText(value: unknown, max = 8000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function escapeFormula(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function mapNote(record: any) {
  const rawNote = record?.fields?.[activeFields().NOTE] ?? ''
  const fast36 = decodeClinicFast36(rawNote, record?.id ?? '')
  const followup = decodeClinicFollowup(rawNote)
  const messageDraft = decodeClinicMessageDraft(rawNote)
  return {
    id: record?.id ?? '',
    noteAt: record?.fields?.[activeFields().NOTE_AT] ?? null,
    authorEmail: record?.fields?.[activeFields().AUTHOR_EMAIL] ?? '',
    authorLabel: record?.fields?.[activeFields().AUTHOR_LABEL] ?? '',
    noteType: record?.fields?.[activeFields().NOTE_TYPE] ?? 'General',
    note: fast36 ? `FAST 36 · semana ${fast36.week} · inicio local ${fast36.localStart} (${fast36.timeZone}) · ${fast36.provisional ? 'horario provisional' : 'horario confirmado'} · resultado: ${fast36.status}` : followup?.action ?? messageDraft?.body ?? rawNote,
    followupRequired: record?.fields?.[activeFields().FOLLOWUP_REQUIRED] === true,
    followupDate: record?.fields?.[activeFields().FOLLOWUP_DATE] ?? null,
    followup,
    messageDraft,
  }
}

export async function GET(request: NextRequest) {
  try {
    await requireFounder()
    const patientId = safeText(request.nextUrl.searchParams.get('patientId'), 100)
    if (!patientId.startsWith('rec')) return NextResponse.json({ ok: false }, { status: 400 })

    const params = new URLSearchParams({
      pageSize: '100',
      filterByFormula: clinicRecordFilter(patientId, 'Note Key'),
      returnFieldsByFieldId: 'true',
    })
    params.append('sort[0][field]', 'Note At')
    params.append('sort[0][direction]', 'desc')

    const response = await fetch(`${baseUrl()}?${params}`, { headers: headers(), cache: 'no-store' })
    if (!response.ok) return NextResponse.json({ ok: false }, { status: 500 })
    const data = await response.json()

    const notes = (data.records ?? []).filter((record: any) => clinicRecordInScope(record.fields ?? {}, patientId, {patientId: activeFields().PATIENT_ID, preview: activeFields().PREVIEW_ONLY, key: activeFields().NOTE_KEY})).filter((record: any) => !decodeClinicMaterialEvent(record.fields?.[activeFields().NOTE])).map(mapNote)

    return NextResponse.json({ ok: true, notes })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'FORBIDDEN'
    const status = message === 'CLINIC_CANDIDATE_READ_ONLY' ? 409 : message === 'NOT_FOUND' ? 404 : message === 'UNAUTHENTICATED' ? 401 : 403
    return NextResponse.json({ ok: false }, { status })
  }
}

export async function POST(request: NextRequest) {
  try {
    assertClinicSourceWriteAllowed()
    const actor = await requireFounder()
    const body = await request.json()
    const patientId = safeText(body.patientId, 100)
    const isStructuredFollowup = body.kind === 'followup'
    const isMessageDraft = body.kind === 'messageDraft'
    const action = safeText(body.action)
    const priority = CLINIC_FOLLOWUP_PRIORITIES.includes(body.priority as ClinicFollowupPriority)
      ? body.priority as ClinicFollowupPriority
      : 'Normal'
    const status = CLINIC_FOLLOWUP_STATUSES.includes(body.status as ClinicFollowupStatus)
      ? body.status as ClinicFollowupStatus
      : 'Pendiente'
    const messageBody = safeText(body.messageBody)
    const messageChannel = CLINIC_MESSAGE_CHANNELS.includes(body.channel as ClinicMessageChannel)
      ? body.channel as ClinicMessageChannel
      : 'SMS'
    const messagePurpose = CLINIC_MESSAGE_PURPOSES.includes(body.purpose as ClinicMessagePurpose)
      ? body.purpose as ClinicMessagePurpose
      : 'General'
    const messageStatus = CLINIC_MESSAGE_STATUSES.includes(body.messageStatus as ClinicMessageStatus)
      ? body.messageStatus as ClinicMessageStatus
      : 'Borrador'
    const note = isStructuredFollowup
      ? encodeClinicFollowup({ action, priority, status })
      : isMessageDraft
        ? encodeClinicMessageDraft({
          channel: messageChannel,
          purpose: messagePurpose,
          status: messageStatus,
          subject: safeText(body.subject, 500),
          body: messageBody,
        })
        : safeText(body.note)
    const noteType = isStructuredFollowup
      ? 'Seguimiento'
      : isMessageDraft
        ? 'General'
        : ['Consulta', 'Entrevista', 'Seguimiento', 'General'].includes(body.noteType) ? body.noteType : 'General'
    const followupRequired = isStructuredFollowup ? clinicFollowupIsPending(status) : body.followupRequired === true
    const rawFollowupDate = followupRequired ? safeText(body.followupDate, 20) : ''
    const followupDate = rawFollowupDate ? normalizeClinicIsoDate(rawFollowupDate) : null

    if (!patientId.startsWith('rec') || !note || (isStructuredFollowup && !action) || (isMessageDraft && !messageBody)) {
      return NextResponse.json({ ok: false, error: 'invalid_input' }, { status: 400 })
    }
    if (rawFollowupDate && !followupDate) {
      return NextResponse.json({ ok: false, error: 'invalid_followup_date' }, { status: 400 })
    }

    const patient = await getClienteById(patientId)
    if (!patient) return NextResponse.json({ ok: false, error: 'patient_not_found' }, { status: 404 })

    const now = new Date().toISOString()
    const noteKey = clinicRecordKey(`${patientId}:${Date.now()}`)
    const patientName = String(patient.fields['Nombre Completo'] ?? 'Paciente')

    const fields: Record<string, unknown> = {
      [activeFields().NOTE_KEY]: noteKey,
      [activeFields().PATIENT]: [patientId],
      [activeFields().PATIENT_ID]: patientId,
      [activeFields().PATIENT_NAME]: patientName,
      [activeFields().NOTE_AT]: now,
      [activeFields().AUTHOR_EMAIL]: actor.email,
      [activeFields().AUTHOR_LABEL]: 'Rom / Founder',
      [activeFields().NOTE_TYPE]: noteType,
      [activeFields().NOTE]: note,
      [activeFields().FOLLOWUP_REQUIRED]: followupRequired,
      [activeFields().PREVIEW_ONLY]: clinicUsesPreviewRecords(),
    }
    if (followupDate) fields[activeFields().FOLLOWUP_DATE] = followupDate
    const visibilityField = activeFields().VISIBILITY
    if (visibilityField) fields[visibilityField] = 'Solo personal'

    const response = await fetch(`${baseUrl()}?returnFieldsByFieldId=true`, {
      method: 'POST',
      headers: headers(),
      cache: 'no-store',
      body: JSON.stringify({ records: [{ fields }], typecast: true }),
    })
    if (!response.ok) {
      console.error('clinic_notes_save_failed', { status: response.status })
      return NextResponse.json({ ok: false, error: 'save_failed' }, { status: 500 })
    }
    const saved = await response.json()
    const savedRecordId = saved.records?.[0]?.id
    if (!savedRecordId) {
      console.error('clinic_notes_verify_failed', { reason: 'missing_record' })
      return NextResponse.json({ ok: false, error: 'verify_failed' }, { status: 500 })
    }
    const verifyResponse = await fetch(`${baseUrl()}/${savedRecordId}?returnFieldsByFieldId=true`, {
      headers: headers(),
      cache: 'no-store',
    })
    if (!verifyResponse.ok) {
      console.error('clinic_notes_verify_failed', { status: verifyResponse.status })
      return NextResponse.json({ ok: false, error: 'verify_failed' }, { status: 500 })
    }
    const rawSavedNote = await verifyResponse.json()
    if (!clinicRecordInScope(rawSavedNote.fields ?? {}, patientId, {patientId: activeFields().PATIENT_ID, preview: activeFields().PREVIEW_ONLY, key: activeFields().NOTE_KEY})) return NextResponse.json({ ok: false, error: 'verify_failed' }, { status: 500 })
    const savedNote = mapNote(rawSavedNote)
    if (!savedNote.id || (followupDate && savedNote.followupDate !== followupDate)) {
      console.error('clinic_notes_verify_failed', { hasRecord: Boolean(savedNote.id), expectedDate: Boolean(followupDate) })
      return NextResponse.json({ ok: false, error: 'verify_failed' }, { status: 500 })
    }

    return NextResponse.json({ ok: true, saved: savedNote })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'FORBIDDEN'
    const status = message === 'CLINIC_CANDIDATE_READ_ONLY' ? 409 : message === 'NOT_FOUND' ? 404 : message === 'UNAUTHENTICATED' ? 401 : 403
    return NextResponse.json({ ok: false }, { status })
  }
}

export async function PATCH(request: NextRequest) {
  try {
    assertClinicSourceWriteAllowed()
    await requireFounder()
    const body = await request.json()
    const patientId = safeText(body.patientId, 100)
    const recordId = safeText(body.recordId, 100)
    if (!patientId.startsWith('rec') || !recordId.startsWith('rec')) {
      return NextResponse.json({ ok: false, error: 'invalid_input' }, { status: 400 })
    }

    const currentResponse = await fetch(`${baseUrl()}/${recordId}?returnFieldsByFieldId=true`, {
      headers: headers(),
      cache: 'no-store',
    })
    if (!currentResponse.ok) return NextResponse.json({ ok: false, error: 'followup_not_found' }, { status: 404 })
    const current = await currentResponse.json()
    if (!clinicRecordInScope(current.fields ?? {}, patientId, {patientId: activeFields().PATIENT_ID, preview: activeFields().PREVIEW_ONLY, key: activeFields().NOTE_KEY})) {
      return NextResponse.json({ ok: false, error: 'patient_mismatch' }, { status: 403 })
    }

    const existingMessageDraft = decodeClinicMessageDraft(current.fields?.[activeFields().NOTE])
    if (body.kind === 'messageDraft') {
      if (!existingMessageDraft) return NextResponse.json({ ok: false, error: 'not_message_draft' }, { status: 400 })
      const messageBody = safeText(body.messageBody) || existingMessageDraft.body
      const channel = CLINIC_MESSAGE_CHANNELS.includes(body.channel as ClinicMessageChannel)
        ? body.channel as ClinicMessageChannel
        : existingMessageDraft.channel
      const purpose = CLINIC_MESSAGE_PURPOSES.includes(body.purpose as ClinicMessagePurpose)
        ? body.purpose as ClinicMessagePurpose
        : existingMessageDraft.purpose
      const status = CLINIC_MESSAGE_STATUSES.includes(body.messageStatus as ClinicMessageStatus)
        ? body.messageStatus as ClinicMessageStatus
        : existingMessageDraft.status
      const subject = typeof body.subject === 'string' ? safeText(body.subject, 500) : existingMessageDraft.subject
      const response = await fetch(baseUrl(), {
        method: 'PATCH',
        headers: headers(),
        cache: 'no-store',
        body: JSON.stringify({
          records: [{
            id: recordId,
            fields: {
              [activeFields().NOTE]: encodeClinicMessageDraft({ channel, purpose, status, subject, body: messageBody }),
              [activeFields().FOLLOWUP_REQUIRED]: false,
            },
          }],
          typecast: true,
        }),
      })
      if (!response.ok) return NextResponse.json({ ok: false, error: 'update_failed' }, { status: 500 })
      return NextResponse.json({ ok: true, updated: true })
    }

    const existing = decodeClinicFollowup(current.fields?.[activeFields().NOTE])
    if (!existing) return NextResponse.json({ ok: false, error: 'not_structured_followup' }, { status: 400 })

    const action = safeText(body.action) || existing.action
    const priority = CLINIC_FOLLOWUP_PRIORITIES.includes(body.priority as ClinicFollowupPriority)
      ? body.priority as ClinicFollowupPriority
      : existing.priority
    const status = CLINIC_FOLLOWUP_STATUSES.includes(body.status as ClinicFollowupStatus)
      ? body.status as ClinicFollowupStatus
      : existing.status
    const followupDate = safeText(body.followupDate, 20)
    const fields: Record<string, unknown> = {
      [activeFields().NOTE]: encodeClinicFollowup({ action, priority, status }),
      [activeFields().FOLLOWUP_REQUIRED]: clinicFollowupIsPending(status),
    }
    if (followupDate) fields[activeFields().FOLLOWUP_DATE] = followupDate

    const response = await fetch(baseUrl(), {
      method: 'PATCH',
      headers: headers(),
      cache: 'no-store',
      body: JSON.stringify({ records: [{ id: recordId, fields }], typecast: true }),
    })
    if (!response.ok) return NextResponse.json({ ok: false, error: 'update_failed' }, { status: 500 })
    return NextResponse.json({ ok: true, updated: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'FORBIDDEN'
    const status = message === 'CLINIC_CANDIDATE_READ_ONLY' ? 409 : message === 'NOT_FOUND' ? 404 : message === 'UNAUTHENTICATED' ? 401 : 403
    return NextResponse.json({ ok: false }, { status })
  }
}
