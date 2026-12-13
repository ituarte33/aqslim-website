import { getPhaseGuide } from './phase-materials'
import { buildAQSLIMPhaseFoodPolicyContext } from './aqslim-phase-food-policy'

export type AQBuddyPortalContextInput = {
  firstName?: string | null
  language?: 'es' | 'en' | null
  unit?: 'lb' | 'kg' | null
  planName?: string | null
  calorieTarget?: number | null
  phase?: string | null
  weekInPhase?: number | null
  phaseStartDate?: string | null
  estimatedPhaseChange?: string | null
  nextPhase?: string | null
  specialInstructions?: string | null
  nextReview?: string | null
  currentWeight?: number | null
  goalWeight?: number | null
}

function present(value: unknown): value is string | number {
  return (typeof value === 'string' && value.trim().length > 0)
    || (typeof value === 'number' && Number.isFinite(value))
}

// General Jing references from 12-Biblioteca de Alimentos AQSLIM, v1.0.
const JING_FOOD_REFERENCE = [
  'Jing food reference (AQSLIM Food Library v1.0), general examples only:',
  '- Protein examples: chicken, turkey, beef, pork, fish, seafood, tuna, sardines, and eggs.',
  '- Vegetable examples: lettuce, spinach, cucumber, zucchini, cauliflower, broccoli, celery, cabbage, green beans, and asparagus.',
  '- Olive oil is listed as a fat option. Keep the existing limits on default foods and apply recorded instructions and exclusions before suggesting ingredients.',
  'When asked for meal ideas or today’s food recommendations, lead with up to three concrete meal ideas with brief preparation, using compatible ingredients from this reference. If a meal is specified, tailor the ideas to it. Otherwise offer ideas the patient can use for their next meal. Do not assume individual portions or remaining daily carbs. If an individual allowance is unavailable, distinguish it from the phase reference you do have.',
].join('\n')

export function buildAQBuddyPortalContext(
  portal: AQBuddyPortalContextInput | null,
  deploymentEnvironment = process.env.VERCEL_ENV,
): string {
  if (!portal) return ''

  const rows: Array<[string, unknown]> = [
    ['First name', portal.firstName],
    ['Preferred language', portal.language],
    ['Weight unit', portal.unit],
    ['Plan', portal.planName],
    ['Calorie target', portal.calorieTarget],
    ['Current phase', portal.phase],
    ['Week in current phase', portal.weekInPhase],
    ['Phase start date', portal.phaseStartDate],
    ['Estimated phase change', portal.estimatedPhaseChange],
    ['Next phase', portal.nextPhase],
    ['Special instructions', portal.specialInstructions],
    ['Next review', portal.nextReview],
    ['Current weight', portal.currentWeight],
    ['Goal weight', portal.goalWeight],
  ]

  const facts = rows
    .filter(([, value]) => present(value))
    .map(([label, value]) => `- ${label}: ${value}`)

  if (facts.length === 0) return ''

  const phaseFoodPolicy = buildAQSLIMPhaseFoodPolicyContext({
    phase: portal.phase ?? null,
    weekInPhase: portal.weekInPhase ?? null,
  })

  const jingGuide = deploymentEnvironment === 'preview' && portal.phase === 'Jing'
    ? getPhaseGuide(portal.phase)
    : null
  const jingReference = jingGuide
    ? [
        'AQSLIM JING PHASE GUIDE — GENERAL MATERIAL SHOWN IN MY AQSLIM',
        portal.language === 'en' ? jingGuide.purposeEn : jingGuide.purposeEs,
        'The general guide and food reference complement the recorded plan. Specific documented instructions take precedence. Do not claim to have read individual attachments.',
        JING_FOOD_REFERENCE,
      ].join('\n')
    : ''

  return [
    'VERIFIED PATIENT PORTAL CONTEXT — AUTHENTICATED AQSLIM DATA',
    'Use these values as the patient’s current canonical portal facts when answering. Do not infer or invent any field that is not listed. If a value conflicts with user-provided text, acknowledge the discrepancy and prefer the verified portal value for AQSLIM phase/plan status unless the user is reporting a newer event that requires AQSLIM review.',
    ...facts,
    phaseFoodPolicy,
    jingReference,
  ].filter(Boolean).join('\n')
}
