'use client'
import { useState, useTransition } from 'react'
import type { reviewConsultationAdministration } from '@/lib/clinic-consultation-admin'
import { changeConsultation } from './actions'
type Review=Awaited<ReturnType<typeof reviewConsultationAdministration>>['review']
const control={padding:'10px 14px',background:'#191711',border:'1px solid #66552d',color:'#E2C87A',borderRadius:6}
export function ConsultationManagement({review}:{review:Review}) {
  const [action,setAction]=useState<'weight'|'void'|'restore'|null>(null)
  const [reason,setReason]=useState(''),[confirmation,setConfirmation]=useState(''),[weight,setWeight]=useState('')
  const [unit,setUnit]=useState<'lb'|'kg'>('lb'),[message,setMessage]=useState('')
  const [busy,startTransition]=useTransition()
  const word=action==='weight'?'REGISTRAR PESO':action==='void'?'ANULAR CONSULTA':'RESTAURAR CONSULTA'
  function choose(value:typeof action){setAction(value);setConfirmation('');setReason('');setMessage('')}
  function execute(){
    if(!action||!review.executionEnabled||busy||confirmation!==word)return
    setMessage('')
    startTransition(async()=>{
      try {
        const result=await changeConsultation({patientId:review.patientId,consultationId:review.consultationId,action,
          fingerprint:review.fingerprint,confirmation,weight,unit,reason})
        if(!result.verified)throw new Error()
        window.location.href='/dashboard/'+review.patientId
      } catch {setMessage('No se pudo verificar el cambio. Recarga y revisa la consulta antes de repetirlo.')}
    })
  }
  return <section aria-label="Administrar consulta" style={{border:'1px solid #66552d',padding:20,marginBottom:24,borderRadius:8,color:'#D9D5CF'}}>
    <h2 style={{fontFamily:'Georgia,serif',fontWeight:400,fontSize:23,margin:'0 0 10px'}}>Administrar consulta</h2>
    {review.state==='voided'?<p role="status">Consulta anulada. Se conserva el registro original; puedes restaurarlo.</p>:review.state==='invalid'?<p role="status">La consulta requiere revisión de su historial.</p>:review.missingWeight?<p role="status" style={{color:'#E2C87A'}}>Peso pendiente de registrar. Añade únicamente el peso real medido en esa visita.</p>:null}
    {review.state==='active'&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
      {review.missingWeight&&<button type="button" style={control} onClick={()=>choose('weight')}>Registrar peso faltante</button>}
      <button type="button" style={control} onClick={()=>choose('void')}>Anular consulta</button>
    </div>}
    {review.state==='voided'&&<button type="button" style={control} onClick={()=>choose('restore')}>Restaurar consulta</button>}
    {action&&<div style={{marginTop:16,display:'grid',gap:10}}>
      <p style={{margin:0}}>{action==='weight'?'Se modificará solamente el peso de esta consulta.':action==='void'?'La consulta se retirará del historial activo y progreso. Se conservará el original y el motivo; el acceso y las citas requieren revisión por separado.':'La consulta volverá a aparecer en el historial activo.'}</p>
      {action==='void'&&review.voidBlockers.map(blocker=><p key={blocker} style={{color:'#E0A0A0',margin:0}}>{blocker}</p>)}
      {action==='weight'?<div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        <label>Peso real <input aria-label="Peso real" type="number" min="1" step="0.1" value={weight} onChange={e=>setWeight(e.target.value)} style={control}/></label>
        <select aria-label="Unidad" value={unit} onChange={e=>setUnit(e.target.value as 'lb'|'kg')} style={control}><option value="lb">lb</option><option value="kg">kg</option></select>
      </div>:<label>Motivo <textarea style={{...control,display:'block',width:'100%',boxSizing:'border-box'}} value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/></label>}
      {!review.executionEnabled?<p role="status" style={{color:'#E2C87A',margin:0}}>Preview de solo lectura: no se modificará el expediente.</p>:<>
        <label>Escribe {word} <input style={{...control,display:'block',width:'100%',boxSizing:'border-box'}} value={confirmation} onChange={e=>setConfirmation(e.target.value.toUpperCase())}/></label>
        <button type="button" style={control} disabled={busy||confirmation!==word||(action==='weight'?!weight:reason.trim().length<5)||(action==='void'&&review.voidBlockers.length>0)} onClick={execute}>Confirmar {action==='weight'?'peso':action==='void'?'anulación':'restauración'}</button>
      </>}
      <button type="button" style={control} onClick={()=>choose(null)}>Cancelar</button>
    </div>}
    {review.history.length>0&&<details style={{marginTop:12}}><summary>Historial de administración</summary><ul>{review.history.map((event,i)=><li key={i}>{event.at.slice(0,10)} · {event.action==='void'?'Anulada':'Restaurada'} · {event.reason}</li>)}</ul></details>}
    {message&&<p role="alert" style={{color:'#E0A0A0'}}>{message}</p>}
  </section>
}
