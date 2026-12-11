import Link from 'next/link'
import type { MealSlot } from '@/lib/nutrition/types'
import { redirect } from 'next/navigation'
import { getRole } from '@/lib/auth'
import { demoProfilePath, firstProfileParam } from '@/lib/demo-profile-route'
import { buildSyntheticDemoContext } from '@/lib/patient-portal-demo'
import { BuddyView } from '../../buddy/buddy-view'

type Props = {
  searchParams: Promise<{ profile?: string | string[]; meal?: string | string[] }>
}

export default async function DemoBuddyPage({ searchParams }: Props) {
  if (await getRole() !== 'admin') redirect('/my-aqslim')
  const params = await searchParams
  const { data, plan } = buildSyntheticDemoContext(firstProfileParam(params.profile))

  const requestedMeal = firstProfileParam(params.meal)
  if (requestedMeal) {
    const hour = Number(new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: 'numeric',
      hourCycle: 'h23',
    }).format(new Date()))
    const scheduled: MealSlot = hour < 11 ? 'first_meal' : hour < 16 ? 'lunch' : 'dinner'
    const group = plan.groups.find(item => item.slot === requestedMeal)
      ?? plan.groups.find(item => item.slot === scheduled)
      ?? plan.groups[0]
    const es = data.language === 'es'
    const labels = es
      ? { first_meal: 'Primera comida', lunch: 'Comida', dinner: 'Cena' }
      : { first_meal: 'First meal', lunch: 'Lunch', dinner: 'Dinner' }
    const path = demoProfilePath('/my-aqslim/demo/buddy', true, plan.profile.id)
    const options = group?.options ?? []

    return (
      <main>
        <p>{es ? 'Vista previa · perfil ficticio' : 'Preview · fictional profile'}</p>
        <h1>{group ? labels[group.slot] : (es ? 'Ideas para comer' : 'Meal ideas')}</h1>
        <nav aria-label={es ? 'Tipo de comida' : 'Meal type'}>
          <ul>
            {plan.groups.map(item => (
              <li key={item.slot}>
                <Link aria-current={item === group ? 'page' : undefined} href={`${path}&meal=${item.slot}`}>
                  {labels[item.slot]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {options.length < 3 && (
          <p>{es ? 'Este perfil tiene menos de tres opciones compatibles.' : 'This profile has fewer than three compatible options.'}</p>
        )}
        <ol>
          {options.map(option => (
            <li key={option.id}>
              <h2>{option.name[data.language]}</h2>
              <p>{option.portion[data.language]}</p>
              {option.componentNames.length > 0 && <p>{option.componentNames.map(name => name[data.language]).join(', ')}</p>}
              <p>{option.minutes} min · {option.totals.netCarbsG} g {es ? 'de carbohidratos netos estimados' : 'estimated net carbs'}</p>
            </li>
          ))}
        </ol>
        <Link href={demoProfilePath('/my-aqslim/demo', true, plan.profile.id)}>{es ? 'Volver al inicio' : 'Back to home'}</Link>
      </main>
    )
  }

  return <BuddyView data={data} demo demoProfileId={plan.profile.id} />
}
