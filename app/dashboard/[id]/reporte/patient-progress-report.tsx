'use client'
import type { Cliente, Consulta } from '@/lib/airtable'

export function PatientProgressReport({ patient, consultations }: { patient: Cliente; consultations: Consulta[] }) {
  const fields = patient.fields
  const heightCm = Number(fields['Estatura (cm)'])
  const visits = [...consultations].filter(item => item.fields['Fecha Consulta']).sort((a, b) => String(a.fields['Fecha Consulta']).localeCompare(String(b.fields['Fecha Consulta'])))
  const withWeight = visits.filter(item => Number(item.fields['Peso (kg)']) > 0)
  const first = withWeight[0]
  const latest = withWeight[withWeight.length - 1]
  const bmi = (item: Consulta | undefined) => item && heightCm > 0 ? Number(item.fields['Peso (kg)']) / ((heightCm / 100) ** 2) : null
  const firstBmi = bmi(first)
  const currentBmi = bmi(latest)
  const weightChange = first && latest ? Number(latest.fields['Peso (kg)']) - Number(first.fields['Peso (kg)']) : null
  const recommendations = [...visits].reverse().find(item => String(item.fields['Recomendaciones al Cliente'] ?? '').trim())?.fields['Recomendaciones al Cliente']
  const recent = latest?.fields
  const email = String(fields.Email ?? '')
  const name = String(fields['Nombre Completo'] ?? 'Paciente')
  const reportSubject = 'Resumen de progreso AQSLIM'
  const reportBody = 'Hola ' + name + ',%0D%0A%0D%0AAdjunto tu resumen de progreso de AQSLIM. Si tienes preguntas, podemos revisarlo en tu próxima consulta.%0D%0A%0D%0ASaludos,%0D%0AAQSLIM Wellness Center'
  const dateLabel = (value: unknown) => value ? new Date(String(value) + 'T12:00:00').toLocaleDateString('es-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '—'
  const number = (value: unknown, digits = 1) => Number.isFinite(Number(value)) && value !== '' && value != null ? Number(value).toFixed(digits) : '—'
  const hasMeasures = recent && ['Cintura (cm)', 'Cadera (cm)', 'Brazos (cm)', 'Muslos (cm)', 'Pecho/Busto (cm)'].some(key => recent[key] != null)
  return <main className="report-page">
    <style jsx global>{`
      @page { size: letter; margin: 0.65in; }
      @media print { body { background: #fff !important; color: #181818 !important; } .no-print { display: none !important; } .report-page { max-width: none !important; padding: 0 !important; } .report-card { border-color: #bbb !important; background: #fff !important; break-inside: avoid; } }
    `}</style>
    <div className="no-print" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 24 }}>
      <button type="button" onClick={() => window.print()} style={{ padding: '12px 18px', background: '#C9A84C', color: '#111', border: 0, cursor: 'pointer', fontWeight: 600 }}>Imprimir / Guardar como PDF</button>
      {email && <a href={'mailto:' + encodeURIComponent(email) + '?subject=' + encodeURIComponent(reportSubject) + '&body=' + reportBody} style={{ padding: '11px 18px', border: '1px solid #C9A84C', color: '#E2C87A', textDecoration: 'none' }}>Preparar correo</a>}
      <a href={'/dashboard/' + patient.id} style={{ padding: '11px 18px', color: '#E2C87A' }}>← Volver al expediente</a>
    </div>
    <p className="no-print" style={{ color: '#9A9590', marginBottom: 20 }}>Para enviarlo por correo, guarda primero este reporte como PDF y adjúntalo al mensaje que se abrirá.</p>
    <header style={{ borderBottom: '2px solid #C9A84C', paddingBottom: 18, marginBottom: 24 }}>
      <div style={{ letterSpacing: '.18em', color: '#C9A84C', fontSize: 13 }}>AQSLIM WELLNESS CENTER</div>
      <h1 style={{ fontFamily: 'Georgia,serif', fontSize: 34, fontWeight: 400, margin: '12px 0 6px' }}>Resumen de progreso</h1>
      <div style={{ color: '#777' }}>{name} · Preparado el {new Date().toLocaleDateString('es-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
    </header>
    <section className="report-card" style={{ padding: 18, border: '1px solid #66552d', marginBottom: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: 'Georgia,serif', fontWeight: 400 }}>Tu avance registrado</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 12 }}>
        <Metric title="Peso inicial" value={first ? number(first.fields['Peso (kg)']) + ' kg' : 'Sin registro'} />
        <Metric title="Peso más reciente" value={latest ? number(latest.fields['Peso (kg)']) + ' kg' : 'Sin registro'} />
        <Metric title="Cambio registrado" value={weightChange == null ? '—' : (weightChange > 0 ? '+' : '') + number(weightChange) + ' kg'} />
        {firstBmi != null && <Metric title="IMC inicial*" value={number(firstBmi)} />}
        {currentBmi != null && <Metric title="IMC más reciente*" value={number(currentBmi)} />}
      </div>
      {first && <p style={{ color: '#777', fontSize: 13, marginBottom: 0 }}>Registros de peso: {dateLabel(first.fields['Fecha Consulta'])} a {dateLabel(latest?.fields['Fecha Consulta'])}. El cambio compara el primer y el registro más reciente disponibles.</p>}
      {fields['Meta del Cliente'] && <p><strong>Meta compartida:</strong> {String(fields['Meta del Cliente'])}</p>}
      {heightCm > 0 && <p style={{ color: '#777', fontSize: 12 }}>*IMC calculado con la estatura registrada ({number(heightCm, 0)} cm) y el peso de cada consulta. Es un indicador informativo, no un diagnóstico.</p>}
    </section>
    {hasMeasures && <section className="report-card" style={{ padding: 18, border: '1px solid #ddd', marginBottom: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: 'Georgia,serif', fontWeight: 400 }}>Medidas corporales más recientes</h2>
      <p style={{ color: '#777' }}>{dateLabel(recent?.['Fecha Consulta'])}</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10 }}>{['Cintura (cm)', 'Cadera (cm)', 'Brazos (cm)', 'Muslos (cm)', 'Pecho/Busto (cm)'].filter(key => recent?.[key] != null).map(key => <Metric key={key} title={key} value={number(recent?.[key]) + ' cm'} />)}</div>
    </section>}
    {recent && ['Cumplimiento Dieta (1-10)', 'Cómo Se Siente (1-10)', 'Nivel de Energía', 'Calidad de Sueño'].some(key => recent[key] != null) && <section className="report-card" style={{ padding: 18, border: '1px solid #ddd', marginBottom: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: 'Georgia,serif', fontWeight: 400 }}>Bienestar registrado</h2>
      <p>{[['Cumplimiento de dieta', 'Cumplimiento Dieta (1-10)'], ['Cómo te sientes', 'Cómo Se Siente (1-10)'], ['Energía', 'Nivel de Energía'], ['Sueño', 'Calidad de Sueño']].filter(([, key]) => recent[key] != null).map(([label, key]) => label + ': ' + String(recent[key])).join(' · ')}</p>
    </section>}
    {recommendations && <section className="report-card" style={{ padding: 18, border: '1px solid #ddd', marginBottom: 18 }}><h2 style={{ marginTop: 0, fontFamily: 'Georgia,serif', fontWeight: 400 }}>Recomendaciones para ti</h2><p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>{String(recommendations)}</p></section>}
    <section className="report-card" style={{ padding: 18, border: '1px solid #ddd', marginBottom: 18 }}>
      <h2 style={{ marginTop: 0, fontFamily: 'Georgia,serif', fontWeight: 400 }}>Historial de peso</h2>
      {withWeight.length ? <table style={{ borderCollapse: 'collapse', width: '100%', textAlign: 'left' }}><thead><tr>{['Fecha', 'Peso', ...(heightCm > 0 ? ['IMC*'] : [])].map(label => <th key={label} style={{ padding: 8, borderBottom: '1px solid #aaa' }}>{label}</th>)}</tr></thead><tbody>{withWeight.map(item => <tr key={item.id}><td style={{ padding: 8, borderBottom: '1px solid #ddd' }}>{dateLabel(item.fields['Fecha Consulta'])}</td><td style={{ padding: 8, borderBottom: '1px solid #ddd' }}>{number(item.fields['Peso (kg)'])} kg</td>{heightCm > 0 && <td style={{ padding: 8, borderBottom: '1px solid #ddd' }}>{number(bmi(item))}</td>}</tr>)}</tbody></table> : <p>Aún no hay pesos registrados para mostrar.</p>}
    </section>
    <footer style={{ borderTop: '1px solid #ddd', paddingTop: 14, color: '#777', fontSize: 12 }}>AQSLIM Wellness Center · Este resumen muestra los datos registrados en las consultas disponibles.</footer>
  </main>
}

function Metric({ title, value }: { title: string; value: string }) { return <div style={{ border: '1px solid #ddd', padding: 12 }}><div style={{ color: '#777', fontSize: 12, marginBottom: 6 }}>{title}</div><strong style={{ fontSize: 20, color: '#222' }}>{value}</strong></div> }