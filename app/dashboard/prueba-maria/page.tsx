import { notFound } from 'next/navigation'
import { getActor } from '@/lib/auth'
import { isMariaPlanLabEnabled } from '@/lib/clinic-runtime-policy'
import { MariaLabClient } from './maria-lab-client'

export const dynamic='force-dynamic'
export default async function MariaLabPage(){
  if(!isMariaPlanLabEnabled())notFound()
  const actor=await getActor()
  if(actor?.role!=='admin'||actor.emailVerified!==true)notFound()
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  return <MariaLabClient today={today}/>
}
