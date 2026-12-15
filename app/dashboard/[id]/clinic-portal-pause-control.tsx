'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
type Review={fingerprint:string;executionEnabled:boolean;alreadyDone:boolean;blockers:string[]}
const style={background:'#17150f',border:'1px solid #66552d',borderRadius:6,color:'#E2C87A',padding:'10px 14px'}
export function ClinicPortalPauseControl({patientId,paused,lang}:{patientId:string;paused:boolean;lang:'es'|'en'}) {
  const router=useRouter(), es=lang==='es'
  const [review,setReview]=useState<Review|null>(null),[reason,setReason]=useState(''),[confirmation,setConfirmation]=useState('')
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('')
  const action=paused?'resume_portal':'pause_portal'
  const word=paused?'REACTIVAR ACCESO':'SUSPENDER ACCESO'
  async function prepare(){
    if(busy)return;setBusy(true);setMessage('');setConfirmation('');setReason('')
    try{
      const response=await fetch('/api/preview/clinic-patient-administration?'+new URLSearchParams({patientId,action}),{cache:'no-store'})
      const data=await response.json()
      if(!response.ok||!data.ok)throw new Error()
      setReview(data.review)
    }catch{setMessage(es?'No se pudo verificar el expediente.':'Unable to verify the record.')}
    finally{setBusy(false)}
  }
  async function execute(){
    if(!review?.executionEnabled||review.alreadyDone||review.blockers.length||confirmation!==word||reason.trim().length<5||busy)return
    setBusy(true);setMessage('')
    try{
      const response=await fetch('/api/preview/clinic-patient-administration',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({patientId,action,fingerprint:review.fingerprint,reason,confirmation})})
      const data=await response.json()
      if(!response.ok||!data.result?.verified||data.result.portalPaused!==!paused)throw new Error()
      setReview(null);setMessage(es?'Acceso actualizado y verificado.':'Access updated and verified.');router.refresh()
    }catch{setReview(null);setMessage(es?'No se pudo verificar el cambio. Vuelve a revisar antes de repetirlo.':'Change not verified. Review again before retrying.')}
    finally{setBusy(false)}
  }
  return <section aria-label={es?'Acceso My AQSLIM':'My AQSLIM access'} style={{border:'1px solid #66552d',padding:16,marginBottom:24,borderRadius:8}}>
    <div style={{display:'flex',alignItems:'center',gap:14,flexWrap:'wrap',justifyContent:'space-between'}}>
      <div><strong>My AQSLIM · {paused?(es?'Suspendido':'Paused'):(es?'Sin suspensión manual':'Not manually paused')}</strong><p style={{fontSize:13,margin:'6px 0 0',color:'#9A9590'}}>{es?'El expediente y las consultas permanecen en Clinic.':'The record and consultations remain in Clinic.'}</p></div>
      <button type="button" style={style} disabled={busy} onClick={()=>void prepare()}>{paused?(es?'Reactivar acceso':'Resume access'):(es?'Suspender acceso':'Pause access')}</button>
    </div>
    {review&&<div style={{display:'grid',gap:10,marginTop:14}}>
      <p style={{margin:0}}>{paused?(es?'Retira esta suspensión manual. Otras restricciones y suscripciones se conservan.':'Remove this manual pause. Other restrictions and subscriptions remain unchanged.'):(es?'El paciente no podrá usar My AQSLIM ni AQ Buddy. Podrás reactivarlo; no se eliminan datos ni se cambian pagos.':'The patient cannot use My AQSLIM or AQ Buddy. You may resume access; data and billing are unchanged.')}</p>
      {review.blockers.map(item=><p key={item} role="alert" style={{margin:0,color:'#E0A0A0'}}>{item}</p>)}
      {!review.executionEnabled?<p role="status" style={{color:'#E2C87A',margin:0}}>{es?'Preview de solo lectura. No se modificará el acceso.':'Read-only Preview. Access will not change.'}</p>:!review.alreadyDone&&!review.blockers.length&&<>
        <label>{es?'Motivo':'Reason'}<textarea style={{...style,display:'block',width:'100%',boxSizing:'border-box'}} value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000}/></label>
        <label>{es?'Escribe':'Type'} {word}<input style={{...style,display:'block',width:'100%',boxSizing:'border-box'}} value={confirmation} onChange={e=>setConfirmation(e.target.value.toUpperCase())}/></label>
        <button type="button" style={style} disabled={busy||reason.trim().length<5||confirmation!==word} onClick={()=>void execute()}>{es?'Confirmar':'Confirm'}</button>
      </>}
      <button type="button" style={style} onClick={()=>setReview(null)}>{es?'Cancelar':'Cancel'}</button>
    </div>}
    {message&&<p role="status" style={{fontSize:13}}>{message}</p>}
  </section>
}
