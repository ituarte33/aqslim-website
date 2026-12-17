// Pure rules shared by the clinical registration, plan and portal.
export function uniqueVerifiedPatient(email: string, verified: boolean, patientId: string, matches: {id:string;fields:{Email?:string}}[]) {
  return verified && !!email.trim() && matches.length === 1 && matches[0].id === patientId
    && matches[0].fields.Email?.trim().toLowerCase() === email.trim().toLowerCase()
}
export const isCycleStart = (type: unknown) => type === 'Cliente Nuevo' || type === 'Cliente Re-Inicio'
export const validWeight = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0
export function clinicalCycleBaseline(consultations: {id:string;fields:{'ID Cliente'?:string[];'Fecha Consulta'?:string;'Tipo de Consulta'?:string;'Peso (kg)'?:number}}[], patientId: string, goal?: number, unit?: string) {
  const visits = consultations.filter(c => c.fields['ID Cliente']?.includes(patientId) && /^\d{4}-\d{2}-\d{2}/.test(c.fields['Fecha Consulta'] ?? '')).sort((a,b) => (a.fields['Fecha Consulta'] ?? '').localeCompare(b.fields['Fecha Consulta'] ?? ''))
  const start = visits.filter(c => isCycleStart(c.fields['Tipo de Consulta'])).at(-1)
  if (!start) return null
  const date = start.fields['Fecha Consulta']!.slice(0,10)
  const weight = start.fields['Peso (kg)']
  const latest = visits.filter(c => c.fields['Fecha Consulta']! >= date && validWeight(c.fields['Peso (kg)']) && !String(c.fields['Tipo de Consulta']).startsWith('Suplementos')).at(-1)
  return {date, restart: start.fields['Tipo de Consulta'] === 'Cliente Re-Inicio', startingWeightKg: validWeight(weight) ? weight : null, currentWeightKg: validWeight(latest?.fields['Peso (kg)']) ? latest!.fields['Peso (kg)']! : null, goalWeightKg: validWeight(goal) ? (unit === 'Lbs' ? goal / 2.2046226218 : goal) : null}
}
