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

// Meal guidance from KenkoPath Fase1 JING Claro.pdf (Drive revision dated 2026-06-16).
const JING_FOOD_REFERENCE = [
  'AQSLIM meal source: KenkoPath Fase1 JING Claro.pdf, phase 01.',
  'Use this document for Jing ingredient and preparation choices ahead of broader food-library examples. Patient-specific instructions documented in this encounter take priority. Never invent an exception or treat the guide as an individual prescription.',
  'For meal ideas, choose from guide-listed proteins such as chicken, turkey, beef, pork, eggs, fish, and seafood. Use unbreaded fish and seafood, and meatballs without flour. For tuna, the guide prefers water-packed.',
  'Guide-listed vegetable examples include nopales, chayote, spinach, mushrooms, broccoli, cabbage, and cauliflower. The guide calls for cooked tomato and limits zucchini and green beans to small amounts. Do not turn the guide’s vegetable allowance into a per-recipe serving.',
  'Avoid adding bread, tortillas, grains, beans, potatoes, avocado, or fruit to the suggested recipes by default. Only apply a patient-specific exception explicitly documented for the current plan. Cheese is optional; favor recipes that do not need it.',
  'The guide expresses its carb target in net carbs. If the recorded plan and guide express targets differently, avoid restating a target in this recipe response and do not convert between total and net carbs without supporting data.',
  'For meal recommendations, put three named dishes first, with two short numbered preparation steps under each. Use the requested meal, or the next meal if unspecified. Choose three compatible options if available; if documented restrictions leave fewer, do not add incompatible options. Do not assign individual quantities unless documented for that dish or ingredient. End with at most one relevant recorded instruction if useful. Answer in the patient’s language.',
].join('\n')

export function buildAQBuddyPortalContext(
  portal: AQBuddyPortalContextInput | null,
  deploymentEnvironment = process.env.VERCEL_ENV,
): string {
  if (!portal) return ''

  const preview = deploymentEnvironment === 'preview'
  const rows: Array<[string, unknown]> = [
    ['First name', portal.firstName],
    ['Preferred language', portal.language],
    ['Weight unit', portal.unit],
    ['Plan', portal.planName],
    ['Calorie target', portal.calorieTarget],
    ['Current phase', portal.phase],
    ['Week in current phase', portal.weekInPhase],
    ['Phase start date', portal.phaseStartDate],
    ['Estimated phase change', preview ? null : portal.estimatedPhaseChange],
    ['Next phase', preview ? null : portal.nextPhase],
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

  const jingGuide = preview && portal.phase === 'Jing'
    ? getPhaseGuide(portal.phase)
    : null
  const jingReference = jingGuide
    ? [
        'AQSLIM JING PHASE GUIDE — GENERAL MATERIAL SHOWN IN MY AQSLIM',
        portal.language === 'en' ? jingGuide.purposeEn : jingGuide.purposeEs,
        'The general guide and the phase PDF complement the recorded plan. Specific documented instructions take precedence. Do not claim to have read individual attachments.',
        JING_FOOD_REFERENCE,
      ].join('\n')
    : ''

  return [
    'VERIFIED PATIENT PORTAL CONTEXT — AUTHENTICATED AQSLIM DATA',
    'Use these values as the patient’s current canonical portal facts when answering. Do not infer or invent any field that is not listed. If a value conflicts with user-provided text, acknowledge the discrepancy and prefer the verified portal value for AQSLIM phase/plan status unless the user is reporting a newer event that requires AQSLIM review.',
    ...(preview ? [
      'Clinic is the source of truth for the current phase. Treat Current phase as active until Clinic records a different phase. Do not end, advance, restart, or propose a phase change based on a calendar date, week count, plan title, notes, or this conversation. If no phase is recorded, say it is unconfirmed.',
      'Never state or infer an end date or duration for the current phase, even if plan titles or notes mention a dated period. If needed, identify Next review as a check-in, never a phase transition. A date on a temporary instruction applies only to that instruction. Do not present an expired or ambiguous temporary instruction as currently active or infer that the formerly restricted activity is now authorized.',
      'For meal suggestions, use the current phase and applicable instructions. Give the requested dishes and steps first. Leave out dates and omit historical instructions that do not affect the dishes.',
    ] : []),
    ...facts,
    phaseFoodPolicy,
    jingReference,
  ].filter(Boolean).join('\n')
}
