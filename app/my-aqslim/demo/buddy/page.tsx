import Link from 'next/link'
import type { MealSlot } from '@/lib/nutrition/types'
import { redirect } from 'next/navigation'
import { getRole } from '@/lib/auth'
import { demoProfilePath, firstProfileParam } from '@/lib/demo-profile-route'
import { buildSyntheticDemoContext } from '@/lib/patient-portal-demo'
import { BuddyView } from '../../buddy/buddy-view'

const PREPARATION: Record<string, Record<'es' | 'en', readonly string[]>> = {
  'PIL-J01': {
    es: ["Bate los huevos.","Saltea el jitomate, la cebolla y el jalapeño en el aceite medido.","Agrega el huevo y el queso Oaxaca. Dobla el omelette cuando el huevo esté cocido."],
    en: ["Beat the eggs.","Sauté the tomato, onion, and jalapeño in the measured oil.","Add the eggs and Oaxaca cheese. Fold the omelet once the eggs are set."],
  },
  'PIL-J02': {
    es: ["Escurre el atún.","Pica el pepino y mézclalo con el atún y la mayonesa medida.","Sirve frío."],
    en: ["Drain the tuna.","Chop the cucumber and mix it with the tuna and measured mayonnaise.","Serve chilled."],
  },
  'PIL-J03': {
    es: ["Corta el pollo, el pimiento y la cebolla en tiras.","Saltea el pollo en el aceite medido hasta que esté completamente cocido.","Agrega el pimiento y la cebolla y termina de saltear."],
    en: ["Slice the chicken, bell pepper, and onion into strips.","Sauté the chicken in the measured oil until fully cooked.","Add the bell pepper and onion and finish sautéing."],
  },
  'PIL-J04': {
    es: ["Corta el bistec en tiras y dóralo en el aceite medido.","Agrega cebolla, jitomate y jalapeño picados.","Termina de cocinar y sirve."],
    en: ["Slice the steak into strips and sear it in the measured oil.","Add chopped onion, tomato, and jalapeño.","Finish cooking and serve."],
  },
  'PIL-J05': {
    es: ["Cocina la tilapia en sartén hasta que esté totalmente cocida.","Retira el pescado y saltea la espinaca con el aceite medido.","Sirve la tilapia con la espinaca."],
    en: ["Pan-cook the tilapia until fully cooked.","Remove the fish and sauté the spinach in the measured oil.","Serve the tilapia with the spinach."],
  },
  'PIL-J06': {
    es: ["Cocina la chuleta en sartén hasta que esté lista.","Calienta los nopales en el mismo sartén.","Sirve la chuleta con los nopales."],
    en: ["Pan-cook the pork chop until done.","Warm the nopales in the same pan.","Serve the chop with the nopales."],
  },
  'PIL-J07': {
    es: ["Pica la coliflor hasta que tenga textura de arroz.","Cocina el pollo en el aceite medido hasta que esté completamente cocido.","Saltea la coliflor y sírvela con el pollo."],
    en: ["Chop the cauliflower into rice-sized pieces.","Cook the chicken in the measured oil until fully cooked.","Sauté the cauliflower and serve it with the chicken."],
  },
  'PIL-J08': {
    es: ["Forma una hamburguesa con la porción de carne molida.","Cocínala completamente en sartén o parrilla.","Sirve sobre la lechuga romana y el jitomate con los ingredientes indicados en tu variante."],
    en: ["Shape the ground beef portion into a patty.","Cook it through in a skillet or on a grill.","Serve over romaine and tomato with the ingredients listed for your variant."],
  },
}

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
              {PREPARATION[option.familyId] && (
                <>
                  <h3>{es ? 'Preparación' : 'Directions'}</h3>
                  <ol>
                    {PREPARATION[option.familyId][data.language].map(step => <li key={step}>{step}</li>)}
                  </ol>
                </>
              )}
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
