import 'server-only'

import { clerkClient } from '@clerk/nextjs/server'
import { recentMealSuggestions } from '@/lib/aq-buddy-meal-history'
import { normalizeFoodPreferences } from '@/lib/nutrition/food-preferences'
import { getBuddyDemoProfile } from '@/lib/demo-profile-route'

type AccountActor = { clerkUserId: string; role: string }

export function mealAccountScope(actor: AccountActor, syntheticProfile: unknown) {
  if (process.env.VERCEL_ENV !== 'preview') return null
  if (syntheticProfile == null || syntheticProfile === '') {
    return { userId: actor.clerkUserId, preferencesKey: 'aqMealPreferences', historyKey: 'aqMealHistory' }
  }
  if (typeof syntheticProfile !== 'string' || actor.role !== 'admin' || !getBuddyDemoProfile(syntheticProfile)) return null
  const suffix = syntheticProfile.split('-').slice(1, -1).join('')
  return { userId: actor.clerkUserId, preferencesKey: `aqMealPreferences${suffix}`, historyKey: `aqMealHistory${suffix}` }
}

type Scope = NonNullable<ReturnType<typeof mealAccountScope>>

export async function readMealAccount(scope: Scope) {
  const clerk = await clerkClient()
  const metadata = (await clerk.users.getUser(scope.userId)).privateMetadata
  const value = metadata[scope.preferencesKey]
  const preferenceRecord = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return {
    preferences: preferenceRecord.preferences ? normalizeFoodPreferences(preferenceRecord.preferences) : null,
    dismissed: preferenceRecord.dismissed === true,
    recentMeals: recentMealSuggestions(metadata[scope.historyKey]),
  }
}

export async function writeMealPreferences(scope: Scope, input: unknown, dismissed: boolean) {
  const preferences = normalizeFoodPreferences(input)
  const bounded = {
    preferredFoods: preferences.preferredFoods.slice(0, 8),
    dislikedFoods: preferences.dislikedFoods.slice(0, 8),
    excludedFoods: preferences.excludedFoods.slice(0, 8),
  }
  const clerk = await clerkClient()
  const record = dismissed ? { dismissed: true } : { dismissed: false, preferences: bounded }
  await clerk.users.updateUserMetadata(scope.userId, { privateMetadata: { [scope.preferencesKey]: record } })
  return record
}

export async function appendMealHistory(scope: Scope, suggestions: unknown) {
  const items = recentMealSuggestions(suggestions)
  if (!items.length) return
  const clerk = await clerkClient()
  const existing = (await clerk.users.getUser(scope.userId)).privateMetadata[scope.historyKey]
  const merged = recentMealSuggestions([...items, ...recentMealSuggestions(existing)]).slice(0, 9)
  await clerk.users.updateUserMetadata(scope.userId, { privateMetadata: { [scope.historyKey]: merged } })
}
