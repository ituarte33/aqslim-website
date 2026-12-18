'use client'

import { createContext, useContext } from 'react'
import Link from 'next/link'

export type ClinicWriteStatus = { readOnly: boolean; candidate: boolean; mariaLab: boolean }
const ClinicWriteContext = createContext<ClinicWriteStatus>({readOnly:false,candidate:false,mariaLab:false})
export function ClinicWriteStatusProvider({status,children}:{status:ClinicWriteStatus;children:React.ReactNode}) {
  return <ClinicWriteContext.Provider value={status}>{children}</ClinicWriteContext.Provider>
}
export function useClinicWriteStatus() { return useContext(ClinicWriteContext) }
export function ClinicWriteNotice({es=true}:{es?:boolean}) {
  const {readOnly,candidate,mariaLab}=useClinicWriteStatus()
  if (!readOnly) return null
  return <aside role="status" style={{margin:'0 0 26px',padding:'14px 18px',border:'1px solid #c9a84c',background:'#292417',color:'#f3df9e',lineHeight:1.5,fontSize:'0.9rem'}}>
    <strong>{candidate ? (es?'MODO DE PRUEBA · SOLO LECTURA':'TEST MODE · READ ONLY') : (es?'GUARDADO TEMPORALMENTE SUSPENDIDO':'SAVING TEMPORARILY PAUSED')}</strong>
    <div>{es?'No se pueden guardar consultas, registros, ediciones ni publicar planes desde esta pantalla.':'Consultations, registrations, edits and plans cannot be saved from this screen.'}</div>
    {candidate && <div style={{display:'flex',gap:20,flexWrap:'wrap',marginTop:8}}>
      <a href="https://www.aqslim.com/dashboard" style={{color:'#f3df9e',textDecoration:'underline'}}>{es?'Abrir Clinic de producción':'Open production Clinic'}</a>
      {mariaLab && <Link href="/dashboard/prueba-maria" style={{color:'#f3df9e',textDecoration:'underline'}}>{es?'Ensayar plan de María (datos ficticios)':'Test Maria’s plan (synthetic data)'}</Link>}
    </div>}
  </aside>
}
