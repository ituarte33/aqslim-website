'use client'

import {useState} from 'react'
import Link from 'next/link'
import { DashboardShell } from '../dashboard-shell'
import { PatientPlanEditor } from '../plans/patient-plan-editor'
import { createMariaPlanSimulation, SIM_PATIENT_ID, type MariaPlanSimulation } from '@/lib/clinic-maria-simulation'
import styles from '../plans/plans.module.css'

const lb=(kg:number|null|undefined)=>typeof kg==='number'?(kg*2.2046226218).toFixed(2)+' lb':'—'
export function MariaLabClient({today}:{today:string}){
  const [lang,setLang]=useState<'es'|'en'>('es')
  const [date,setDate]=useState(today)
  const [weight,setWeight]=useState('')
  const [unit,setUnit]=useState<'lb'|'kg'>('lb')
  const [simulation,setSimulation]=useState<MariaPlanSimulation|null>(null)
  const [view,setView]=useState<ReturnType<MariaPlanSimulation['portal']>>(null)
  const [error,setError]=useState('')
  function start(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault()
    try{
      const lab=createMariaPlanSimulation(date,Number(weight),unit)
      setView(lab.portal());setSimulation(lab);setError('')
    }catch{setError('Introduce una fecha de Re-Inicio válida y un peso ficticio mayor que cero.')}
  }
  function reset(){setSimulation(null);setView(null);setWeight('');setError('')}
  return <DashboardShell user={null} lang={lang} setLang={setLang}>
    <h1 style={{fontFamily:'Georgia, serif',fontSize:'2rem',color:'#e8d19a'}}>Prueba aislada · María</h1>
    <p style={{color:'#d3cec3',lineHeight:1.6}}>Ensayo con datos ficticios. El expediente real de prueba María no se modifica. No se envían correos, ni se registran citas o cobros. Todo se pierde al recargar.</p>
    <section className={styles.editor} aria-label="Re-Inicio ficticio">
      <h2>1. Consulta de Re-Inicio</h2>
      <p>Antes del reinicio: plan Jing desde el 14/07/2026 · 3 mediciones ficticias históricas.</p>
      {!simulation ? <form onSubmit={start}>
        <div className={styles.grid}>
          <label>Fecha de Re-Inicio<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
          <label>Peso inicial medido (ficticio)<input type="number" min="0.1" step="0.1" required value={weight} onChange={e=>setWeight(e.target.value)} placeholder="Ej. 190"/></label>
          <label>Unidad<select value={unit} onChange={e=>setUnit(e.target.value as 'lb'|'kg')}><option value="lb">Libras (lb)</option><option value="kg">Kilogramos (kg)</option></select></label>
        </div>
        <div className={styles.buttons}><button type="submit">Registrar Re-Inicio simulado</button></div>
      </form>:<div><p role="status">Re-Inicio simulado registrado: {weight} {unit} · {date}. Las consultas históricas se conservaron.</p><div className={styles.buttons}><button type="button" onClick={reset}>Reiniciar ensayo</button></div></div>}
      {error&&<p role="alert" style={{color:'#ff9999'}}>{error}</p>}
    </section>
    {simulation&&<>
      <h2 style={{fontFamily:'Georgia, serif',marginTop:28}}>2. Asignar y revisar plan</h2>
      <PatientPlanEditor patientId={SIM_PATIENT_ID} simulation={simulation} onSimulationPublished={()=>setView(simulation.portal())}/>
      {view&&<section className={styles.editor} aria-label="Vista simulada de My AQSLIM" style={{marginTop:24}}>
        <h2>3. Vista simulada de My AQSLIM</h2>
        <p role="status">{view.archives.length?'Plan nuevo publicado en la simulación.':'Maria sigue viendo su plan anterior hasta que revises y simules la publicación.'}</p>
        <p>Cuenta ficticia: {view.name} · {view.livePlan.planLabel} · {view.livePlan.phase} · semana {view.livePlan.phaseWeek}</p>
        <div className={styles.grid}>
          <div><strong>Peso inicial:</strong> {lb(view.startingWeightKg)}</div>
          <div><strong>Peso actual:</strong> {lb(view.currentWeightKg)}</div>
          <div><strong>Peso meta:</strong> {lb(view.livePlan.goalWeightKg)}</div>
          <div><strong>Inicio del ciclo:</strong> {view.livePlan.treatmentStart}</div>
          <div><strong>Mediciones del ciclo:</strong> {view.cycleMeasurements.length}</div>
          <div><strong>Historial conservado:</strong> {view.history.length} consultas · {view.archives.length} plan(es) anterior(es)</div>
        </div>
        <p>Esta vista representa los datos que resultarían de la publicación. No realiza una sesión real de Clerk ni muestra los archivos privados.</p>
      </section>}
    </>}
    <p style={{paddingTop:20}}><Link href="/dashboard/patients" style={{color:'#c9a84c'}}>Volver a Clinic Preview</Link></p>
  </DashboardShell>
}
