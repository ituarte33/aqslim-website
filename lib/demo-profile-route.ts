export type DemoProfileOption = {
  id: string
  firstName: string
  calorieTarget: number
}

export function firstProfileParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export function demoProfilePath(path: string, demo: boolean, profileId?: string) {
  if (!demo || !profileId) return path
  return `${path}?profile=${encodeURIComponent(profileId)}`
}

const BUDDY_DEMO_PROFILES = {
  'SYN-QI-BUDDY': { phase: 'Qi', language: 'es', weekInPhase: 1, specialInstructions: 'No incluir nueces ni semillas.' },
  'SYN-XUE-BUDDY': { phase: 'Xue', language: 'es', weekInPhase: 1, specialInstructions: 'No incluir lácteos.' },
} as const

export function getBuddyDemoProfile(id: unknown) {
  if (id === 'SYN-QI-BUDDY' || id === 'SYN-XUE-BUDDY') return BUDDY_DEMO_PROFILES[id]
  return null
}
