import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getRole } from '@/lib/auth'
import { firstProfileParam, getBuddyDemoProfile } from '@/lib/demo-profile-route'

const profiles = ['SYN-JING-BUDDY', 'SYN-QI-BUDDY', 'SYN-XUE-BUDDY', 'SYN-YANG-SHENG-BUDDY'] as const

export default async function ClinicPhaseTestPage({
  searchParams,
}: {
  searchParams: Promise<{ profile?: string | string[] }>
}) {
  if (process.env.VERCEL_ENV !== 'preview' || await getRole() !== 'admin') {
    redirect('/my-aqslim')
  }

  const profileId = firstProfileParam((await searchParams).profile) ?? profiles[0]
  const profile = getBuddyDemoProfile(profileId)
  if (!profile) redirect('/my-aqslim/demo/phase-test')

  return (
    <main>
      <h1>Clinic · Prueba de cambio de fase</h1>
      <p>Expediente simulado. La selección se aplica solo a esta prueba.</p>
      <p>Fase del plan de prueba: <strong>{profile.phase}</strong></p>
      <form action="/my-aqslim/demo/phase-test" method="get">
        <label htmlFor="test-clinic-phase">Fase</label>
        <select id="test-clinic-phase" name="profile" defaultValue={profileId} key={profileId}>
          {profiles.map(id => (
            <option key={id} value={id}>{getBuddyDemoProfile(id)?.phase}</option>
          ))}
        </select>
        <button type="submit">Aplicar fase al expediente simulado</button>
      </form>
      <Link href={`/my-aqslim/demo/buddy?profile=${encodeURIComponent(profileId)}`}>
        Abrir AQ Buddy con la fase de prueba
      </Link>
    </main>
  )
}

