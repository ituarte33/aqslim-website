import { redirect } from 'next/navigation'
import { getPatientPortalData } from '@/lib/patient-portal'
import { getPilotAccess } from '@/lib/pilot-access'
import { pilotHasFeature } from '@/lib/pilot-policy'
import { hasActiveAccountScanOverride } from '@/lib/scan-account-access'
import { MyAqslimHomeView } from './home-view'

export default async function MyAqslimHomePage() {
  const data = await getPatientPortalData()
  if (!data) redirect('/my-aqslim/no-record')

  const [pilot, accountAccess] = await Promise.all([getPilotAccess(), hasActiveAccountScanOverride()])
  return (
    <MyAqslimHomeView
      data={data}
      showRestaurant={accountAccess || (pilot !== null && pilotHasFeature(pilot, 'restaurant_advisor'))}
      showFridge={pilot !== null && pilotHasFeature(pilot, 'fridge_recipes')}
    />
  )
}
