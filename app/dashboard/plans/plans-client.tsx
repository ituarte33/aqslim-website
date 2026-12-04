'use client'
import { useMemo, useState } from 'react'
import { DashboardShell } from '../dashboard-shell'
import { PatientPlanEditor } from './patient-plan-editor'

export function PlansClient({ user, patients, initialPatientId }: { user: { firstName: string | null; lastName: string | null } | null; patients: { id: string; name: string; email: string }[]; initialPatientId: string }) {
  const [lang, setLang] = useState<'es' | 'en'>('es')
  const [id, setId] = useState(patients.some(patient => patient.id === initialPatientId) ? initialPatientId : '')
  const [query, setQuery] = useState('')
  const es = lang === 'es'
  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase()
    return normalized ? patients.filter(patient => (patient.name + ' ' + patient.email).toLocaleLowerCase().includes(normalized)) : []
  }, [patients, query])
  const selected = patients.find(patient => patient.id === id)
  return <DashboardShell user={user} lang={lang} setLang={setLang}>
    <h1>Planes y guías</h1>
    <p>{es ? 'Selecciona al paciente para revisar y publicar su plan en My AQSLIM.' : 'Select a patient to review and publish their My AQSLIM plan.'}</p>
    <div style={{ maxWidth: 620, marginTop: 18 }}>
      <label style={{ display: 'block', marginBottom: 8 }}>{es ? 'Buscar paciente por nombre o apellido' : 'Search patient by first or last name'}
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder={es ? 'Escribe un nombre o apellido…' : 'Type a first or last name…'} aria-controls="plan-patient-results" style={{ display: 'block', width: '100%', marginTop: 8, padding: '12px 14px', color: '#FAFAF8', background: '#121212', border: '1px solid rgba(201,168,76,.35)', fontSize: 16 }} />
      </label>
      {query.trim() && <div id="plan-patient-results" role="listbox" aria-label={es ? 'Resultados de pacientes' : 'Patient results'} style={{ border: '1px solid rgba(201,168,76,.25)', maxHeight: 260, overflowY: 'auto' }}>
        {filtered.length ? filtered.slice(0, 30).map(patient => <button key={patient.id} type="button" role="option" aria-selected={id === patient.id} onClick={() => { setId(patient.id); setQuery('') }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '12px 14px', color: id === patient.id ? '#E2C87A' : '#FAFAF8', background: id === patient.id ? 'rgba(201,168,76,.12)' : 'transparent', border: 0, borderBottom: '1px solid rgba(255,255,255,.08)', cursor: 'pointer', fontSize: 15 }}>
          <strong>{patient.name}</strong>{patient.email && <span style={{ display: 'block', color: '#9A9590', marginTop: 3 }}>{patient.email}</span>}
        </button>) : <p style={{ padding: '12px 14px', color: '#9A9590' }}>{es ? 'No se encontraron pacientes.' : 'No patients found.'}</p>}
      </div>}
      {selected && <p style={{ marginTop: 12, color: '#9A9590' }}>{es ? 'Paciente seleccionado:' : 'Selected patient:'} <strong style={{ color: '#FAFAF8' }}>{selected.name}</strong></p>}
    </div>
    {id && <PatientPlanEditor key={id} patientId={id} />}
  </DashboardShell>
}