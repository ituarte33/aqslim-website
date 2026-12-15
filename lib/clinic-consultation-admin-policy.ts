// Reversible consultation annulment; the original record and clinical notes stay in Airtable.
const START = '[MYAQ-CONSULTATION-ADMIN-v1]'
const END = '[/MYAQ-CONSULTATION-ADMIN-v1]'
export type ConsultationEvent = { action: 'void' | 'restore'; at: string; actor: string; reason: string }
export type ConsultationAdmin = { state: 'active' | 'voided' | 'invalid'; notes: string; events: ConsultationEvent[] }
type ConsultationRecord = { id: string; fields: Record<string, unknown> }

export function consultationAdministration(value: unknown): ConsultationAdmin {
  const notes = typeof value === 'string' ? value : ''
  if (!notes.includes(START) && !notes.includes(END)) return { state: 'active', notes, events: [] }
  try {
    const parts = notes.split(START)
    if (parts.length !== 2 || parts[0].includes(END)) throw new Error()
    const tail = parts[1].split(END)
    if (tail.length !== 2 || tail[1].trim()) throw new Error()
    const data = JSON.parse(tail[0])
    if (data.version !== 1 || !Array.isArray(data.events) || !data.events.length ||
      data.events.some((event: ConsultationEvent) => !['void','restore'].includes(event.action) || !event.actor ||
        !event.reason || !Number.isFinite(Date.parse(event.at)))) throw new Error()
    let state: 'active' | 'voided' = 'active'
    for (const event of data.events) {
      if ((state === 'active' && event.action !== 'void') || (state === 'voided' && event.action !== 'restore')) throw new Error()
      state = event.action === 'void' ? 'voided' : 'active'
    }
    return {state, notes: parts[0].replace(/\n\n$/, ''), events: data.events}
  } catch { return {state:'invalid',notes:'',events:[]} }
}
export function consultationIsVoided(record: ConsultationRecord) {
  return consultationAdministration(record.fields['Notas del Terapeuta']).state !== 'active'
}
function serialize(notes: string, events: ConsultationEvent[]) {
  if (notes.includes(START) || notes.includes(END)) throw new Error('CONSULTATION_AUDIT_INVALID')
  const result = events.length ? notes + (notes ? '\n\n' : '') + START + '\n' + JSON.stringify({version:1,events}) + '\n' + END : notes
  if (result.length > 95000 || consultationAdministration(result).state === 'invalid') throw new Error('CONSULTATION_AUDIT_INVALID')
  return result
}
export function preserveConsultationAudit(previous: unknown, edited: string) {
  const admin = consultationAdministration(previous)
  if (admin.state !== 'active') throw new Error('CONSULTATION_READ_ONLY')
  return serialize(edited,admin.events)
}
export function consultationVoidBlockers(record: ConsultationRecord): string[] {
  const f = record.fields
  const blockers: string[] = []
  const amounts = ['Monto Cobrado ($)', 'Consulta Cobrado ($)', 'Suplemento(s) Cobrado ($)', 'Envio (Shipping) Cobrado ($)']
  if (amounts.some(key => f[key] !== undefined && f[key] !== null && f[key] !== '' && (!Number.isFinite(Number(f[key])) || Number(f[key]) !== 0))
    || /suplementos vendidos:|total:\s*\$/i.test(consultationAdministration(f['Notas del Terapeuta']).notes)) {
    blockers.push('La consulta tiene cobros o suplementos registrados. Corrige los datos sin anularla; revisa el movimiento financiero por separado.')
  }
  if (f['Email Post-Consulta Enviado'] === true) blockers.push('Ya se envió una comunicación de esta consulta; requiere revisión clínica.')
  // Do not silently discard linked treatment data.
  if (Object.entries(f).some(([key, value]) => /auriculo|tratamiento|recibo|pago|suplemento/i.test(key) &&
      Array.isArray(value) && value.some(x => typeof x === 'string' && /^rec[A-Za-z0-9]{14}$/.test(x)))) {
    blockers.push('Tiene registros de tratamiento o pago vinculados que requieren revisión.')
  }
  return blockers
}
export function consultationAdminNotes(record: ConsultationRecord, event: ConsultationEvent) {
  const admin = consultationAdministration(record.fields['Notas del Terapeuta'])
  if (admin.state === 'invalid' || (event.action === 'void' ? admin.state !== 'active' : admin.state !== 'voided')) throw new Error('CONSULTATION_ADMIN_STATE_CHANGED')
  if (event.action === 'void' && consultationVoidBlockers(record).length) throw new Error('CONSULTATION_VOID_BLOCKED')
  return serialize(admin.notes,[...admin.events,event])
}
export function hasRecordedWeight(record: ConsultationRecord) {
  return typeof record.fields['Peso (kg)'] === 'number' && Number.isFinite(record.fields['Peso (kg)']) && Number(record.fields['Peso (kg)']) > 0
}
