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

// Meal guidance from KenkoPath Fase2 QI Negro.pdf, the phase 02 guide in the progression folder.
const QI_FOOD_REFERENCE = [
  'AQSLIM meal source: KenkoPath Fase2 QI Negro.pdf, phase 02.',
  'Use the Qi guide and the current patient instructions. Appropriate ingredients include unbreaded fish, water-packed tuna, poultry, eggs, and vegetables such as zucchini, chayote, green beans, mushrooms, spinach, nopales, and cucumber.',
  'Qi introduces some berries and nuts or seeds. The guide caps these at half a cup of berries and 30 g of nuts or seeds per day, and lists a 60 g daily cap on the specified cheeses. These are phase-level ceilings, not servings for a dish or individualized targets. Omit excluded foods and never assume how much the patient has already eaten.',
  'Do not add tortillas, bread, rice, beans, pasta, potatoes, sweet fruit, or sweetened dairy by default. Only follow a conflicting allowance if it is explicitly recorded for the current plan.',
  'For meal recommendations, put three named dishes first, with two or three distinct preparation steps each. Choose only compatible dishes, and offer fewer if documented exclusions leave fewer options. Do not invent personalized quantities. Answer in the patient’s language.',
].join('\n')

// Meal guidance from KenkoPath Fase3 XUE Negro.pdf in the progression folder.
const XUE_FOOD_REFERENCE = [
  'AQSLIM meal source: KenkoPath Fase3 XUE Negro.pdf, phase 03.',
  'Xue adds measured legumes such as lentils, chickpeas, and beans; the guide caps cooked legumes at half a cup per day. Small servings of starchy vegetables such as sweet potato or carrots and some whole fruit are also introduced. Introduce one unfamiliar food at a time. The half-cup limit applies to the sum of all cooked legumes in the day. Never put that daily limit in a recipe step or use it as a portion. These are phase-level rules, not personalized portions.',
  'Use familiar low-carbohydrate vegetables and proteins, including salmon, trout, or sardines. Unsweetened Greek yogurt and kefir appear in the guide only when compatible with the current patient instructions. Avoid refined starches, added sugars, and sweetened drinks.',
  'Put three named dishes first, each with two or three preparation steps. Use only options that honor documented restrictions. Do not invent individualized quantities, a daily remaining budget, or a phase-change date. Answer in the patient’s language.',
].join('\n')

// Meal guidance from KenkoPath Fase4 YANGSHENG Negro.pdf in the progression folder.
const YANG_SHENG_FOOD_REFERENCE = [
  'AQSLIM meal source: KenkoPath Fase4 YANGSHENG Negro.pdf, phase 04.',
  'Build meals around vegetables and a compatible protein. This phase allows whole grains such as quinoa, brown rice, oats, or whole-grain bread. The guide allows one serving of whole grains per day and up to one cup of cooked legumes a day. These are daily guide allowances, not assigned serving sizes or remaining budgets.',
  'Whole fruit is preferred to juice. Avocado, olive oil, nuts, and seeds are examples of fat options when compatible with the recorded plan. Refined grains such as white rice and white bread are occasional choices, not defaults for these suggestions. Avoid sugary drinks and added sugar.',
  'Put three named dishes first, each with two or three preparation steps, respecting documented restrictions. If choosing a whole grain or legumes, avoid assuming how much the patient has already eaten. Do not invent individualized quantities or suggest changing the Clinic phase. Answer in the patient’s language.',
].join('\n')

const FAST36_MENTION = /\bfast[\s-]*36\b/i
const SPANISH_MONTHS = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
]

function clinicDate(date: Date) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' }).format(date)
}

function explicitFast36End(instruction: string): string | null {
  const end = instruction.match(/\b(?:hasta(?: el)?|through|until)\s+(\d{4}-\d{2}-\d{2})\b/i)
  const spanish = instruction.toLowerCase().match(/\bhasta(?: el)?\s+(\d{1,2}) de ([a-z]+) de (\d{4})\b/)
  const month = spanish ? SPANISH_MONTHS.indexOf(spanish[2]) + 1 : 0
  const value = end?.[1] ?? (spanish && month
    ? [spanish[3], String(month).padStart(2, '0'), spanish[1].padStart(2, '0')].join('-')
    : null)
  if (!value) return null
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null
}

function previewClinicInstructions(notes: string | null | undefined, today: string) {
  const sentences = (notes ?? '').split(/(?<=[.!?;])\s+|\r?\n/).map(line => line.trim()).filter(Boolean)
  const established = sentences.filter(line => FAST36_MENTION.test(line)
    && /(?:\bsin\s+fast|\bno\s+(?:(?:hacer|realizar|iniciar|reanudar)\s+)?fast|\bavoid\s+fast|\bdo not (?:start |resume |do )?fast)/i.test(line))
  const active = established.some(line => {
    if (/\b(?:vencid[ao]|expired|cancelad[ao]|cancelled|suspendida la restricci[oó]n)\b/i.test(line)) return false
    let end = explicitFast36End(line)
    if (!end && /\b(?:durante este periodo|during this period)\b/i.test(line)) {
      // Resolve a reference to the period only from the immediately preceding Clinic sentence.
      end = explicitFast36End(sentences[sentences.indexOf(line) - 1] ?? '')
    }
    return end ? today <= end : /\b(?:hasta nuevo aviso|until further notice)\b/i.test(line)
  })
  return {
    fastingRestrictionActive: active,
    notes: sentences.filter(line => !FAST36_MENTION.test(line)).join(' '),
  }
}

export function buildAQBuddyPortalContext(
  portal: AQBuddyPortalContextInput | null,
  deploymentEnvironment = process.env.VERCEL_ENV,
  now = new Date(),
): string {
  if (!portal) return ''

  const preview = deploymentEnvironment === 'preview'
  const previewInstructions = preview ? previewClinicInstructions(portal.specialInstructions, clinicDate(now)) : null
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
    ['Special instructions', previewInstructions?.notes ?? portal.specialInstructions],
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

  const foodReference = preview && portal.phase === 'Jing' ? JING_FOOD_REFERENCE
    : preview && portal.phase === 'Qi' ? QI_FOOD_REFERENCE
    : preview && portal.phase === 'Xue' ? XUE_FOOD_REFERENCE
    : preview && portal.phase === 'Yang Sheng' ? YANG_SHENG_FOOD_REFERENCE : null
  const phaseGuide = foodReference ? getPhaseGuide(portal.phase) : null
  const phaseReference = phaseGuide
    ? [
        `AQSLIM ${phaseGuide.phase.toUpperCase()} PHASE GUIDE — GENERAL MATERIAL SHOWN IN MY AQSLIM`,
        portal.language === 'en' ? phaseGuide.purposeEn : phaseGuide.purposeEs,
        'The general guide and the phase PDF complement the recorded plan. Specific documented instructions take precedence. Do not claim to have read individual attachments.',
        foodReference,
      ].join('\n')
    : ''

  return [
    'VERIFIED PATIENT PORTAL CONTEXT — AUTHENTICATED AQSLIM DATA',
    'Use these values as the patient’s current canonical portal facts when answering. Do not infer or invent any field that is not listed. If a value conflicts with user-provided text, acknowledge the discrepancy and prefer the verified portal value for AQSLIM phase/plan status unless the user is reporting a newer event that requires AQSLIM review.',
    ...(preview ? [
      'Clinic is the source of truth for the current phase. Treat Current phase as active until Clinic records a different phase. Do not end, advance, restart, or propose a phase change based on a calendar date, week count, plan title, notes, or this conversation. If no phase is recorded, say it is unconfirmed.',
      'Never state or infer an end date or duration for the current phase, even if plan titles or notes mention a dated period. If needed, identify Next review as a check-in, never a phase transition. A date on a temporary instruction applies only to that instruction. Do not present an expired or ambiguous temporary instruction as currently active or infer that the formerly restricted activity is now authorized.',
      'For meal suggestions, use the current phase and applicable instructions. Give the requested dishes and steps first. Leave out dates and omit historical instructions that do not affect the dishes. Never use a daily ceiling as the quantity in a recipe, a serving suggestion, or the amount the patient has left today. If a serving is not documented for that ingredient or dish, write the preparation without a quantity. If a daily ceiling is relevant, give it separately and explicitly as a daily total.',
    ] : []),
    ...(preview ? [
      'For food recommendations, answer in the language requested in the latest message, using the recorded portal language only if no language is indicated.',
      'For Spanish, use everyday Mexican ingredient names in headings and all preparation steps: frijoles for dry beans, ejotes for green beans, betabel for beet, calabacita for zucchini, jitomate for red tomato, and pimiento morrón for bell pepper. Avoid regionally ambiguous names such as habichuelas, judías verdes, remolacha, and calabacín. These are naming equivalents only; do not introduce ingredients that the current phase or plan excludes.',
      'For English, use familiar Southern California meal names, ingredients and preparations. For example, a grilled chicken and avocado salad, a Baja-style fish and cabbage plate or a grain bowl may be familiar when compatible with the phase and current plan. Do not assume tortillas, avocado or grains are allowed just because they fit the region. Use English ingredient names; explain a regional term briefly when needed.',
      'Vary the main protein across the dishes when three suitable options exist. Two fish or two cuts of the same meat count as the same category for variety. Consider eligible categories from the phase guide such as poultry, fish, eggs, beef, pork, or legumes. In phases where plant proteins are available, consider a legume-based dish if the recorded plan permits it. If recent dishes are visible in this conversation, avoid repeating them when practical. Never claim access to meals outside the available context, or add an excluded food to achieve variety.',
    ] : []),
    ...(previewInstructions?.fastingRestrictionActive
      ? ['Active Clinic instruction: avoid FAST 36. Mention it in a meal recommendation only if relevant.']
      : previewInstructions
        ? ['For meal recommendations, leave FAST 36 out. Clinic has no verified current restriction to relay. An earlier chat, plan title, phase, or fasting history does not establish one. This does not authorize fasting.']
        : []),
    ...facts,
    phaseFoodPolicy,
    phaseReference,
  ].filter(Boolean).join('\n')
}
