import { normalizeFoodPreferences } from '@/lib/nutrition/food-preferences'
import { getActor } from '@/lib/auth'
import { mealAccountScope, readMealAccount, writeMealPreferences } from '@/lib/aq-buddy-meal-account'

async function resolveScope(request: Request) {
  if (process.env.VERCEL_ENV !== 'preview') return null
  const actor = await getActor()
  return actor ? mealAccountScope(actor, new URL(request.url).searchParams.get('profile')) : null
}

export async function GET(request: Request) {
  const scope = await resolveScope(request)
  if (!scope) return Response.json({ error: 'not_available' }, { status: 403 })
  try {
    const { preferences, dismissed } = await readMealAccount(scope)
    return Response.json({ preferences, dismissed }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json({ error: 'preferences_unavailable' }, { status: 503 })
  }
}

export async function PUT(request: Request) {
  const scope = await resolveScope(request)
  if (!scope) return Response.json({ error: 'not_available' }, { status: 403 })
  const input = await request.json().catch(() => null)
  if (!input || typeof input !== 'object' || (!input.dismissed && !input.preferences)) {
    return Response.json({ error: 'invalid_preferences' }, { status: 400 })
  }
  const preferences = normalizeFoodPreferences(input.preferences)
  if (Object.values(preferences).some(foods => foods.length > 8)) {
    return Response.json({ error: 'too_many_preferences' }, { status: 400 })
  }
  try {
    if (input.dismissed === true) {
      const saved = await readMealAccount(scope)
      if (saved.preferences) return Response.json({ preferences: saved.preferences, dismissed: saved.dismissed })
    }
    return Response.json(await writeMealPreferences(scope, preferences, input.dismissed === true))
  } catch {
    return Response.json({ error: 'preferences_unavailable' }, { status: 503 })
  }
}
