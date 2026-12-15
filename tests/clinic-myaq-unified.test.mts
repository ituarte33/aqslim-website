import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  CLINIC_UNIFIED_PREVIEW_BRANCH, CLINIC_UNIFIED_RELEASE_BRANCH, clinicRuntimeMode,
  assertClinicSourceWriteAllowed, isClinicRuntimeOperatorIdentity,
  clinicUsesPreviewRecords, clinicPlanDraftKey,
} from '../lib/clinic-runtime-policy.ts'
import { getBuddyDemoProfile } from '../lib/demo-profile-route.ts'
import { buildDailyAQBuddyGuidance } from '../lib/daily-aq-buddy-guidance.ts'
import { buildAQBuddyPortalContext } from '../lib/aq-buddy-portal-context.ts'

test('the unified Preview is restricted to the exact candidate branch; no production enablement', () => {
  const candidate = { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: CLINIC_UNIFIED_PREVIEW_BRANCH }
  assert.equal(clinicRuntimeMode(candidate), 'candidate')
  assert.equal(clinicRuntimeMode({ ...candidate, VERCEL_ENV: 'production', MYAQ_CLINIC_ENABLED: 'enabled' }), null)
  assert.equal(clinicRuntimeMode({ ...candidate, VERCEL_GIT_COMMIT_REF: 'preview/unrelated' }), null)
  assert.equal(isClinicRuntimeOperatorIdentity({ email: 'outside@example.test', emailVerified: false, environment: candidate }), false)
  const saved = [process.env.VERCEL_ENV, process.env.VERCEL_GIT_COMMIT_REF, process.env.MYAQ_CLINIC_ENABLED]
  try {
    Object.assign(process.env, candidate)
    assert.throws(assertClinicSourceWriteAllowed, /CLINIC_CANDIDATE_READ_ONLY/)
    assert.equal(clinicUsesPreviewRecords(), false)
    assert.equal(clinicPlanDraftKey('rec12345678901234'), 'live:rec12345678901234:v1')
  } finally {
    for (const [i, key] of ['VERCEL_ENV', 'VERCEL_GIT_COMMIT_REF', 'MYAQ_CLINIC_ENABLED'].entries()) {
      if (saved[i] === undefined) delete process.env[key]
      else process.env[key] = saved[i]
    }
  }
})

test('the explicitly approved unified release accepts writes only in enabled production', () => {
  const release = { VERCEL_GIT_COMMIT_REF: CLINIC_UNIFIED_RELEASE_BRANCH, MYAQ_CLINIC_ENABLED: 'enabled' }
  assert.equal(clinicRuntimeMode({ ...release, VERCEL_ENV: 'preview' }), 'candidate')
  assert.equal(clinicRuntimeMode({ ...release, VERCEL_ENV: 'production' }), 'production')
  assert.equal(clinicRuntimeMode({ ...release, VERCEL_ENV: 'production', MYAQ_CLINIC_ENABLED: undefined }), null)
  assert.equal(clinicRuntimeMode({ ...release, VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'release/unrelated' }), null)
})

const profiles = [
  ['SYN-JING-BUDDY', 'Jing'],
  ['SYN-QI-BUDDY', 'Qi'],
  ['SYN-XUE-BUDDY', 'Xue'],
  ['SYN-YANG-SHENG-BUDDY', 'Yang Sheng'],
] as const
for (const [id, phase] of profiles) {
  test('isolated synthetic context selects ' + phase + ' and carries its exclusions', () => {
    const profile = getBuddyDemoProfile(id)
    assert.ok(profile)
    assert.equal(profile.phase, phase)
    const context = buildAQBuddyPortalContext(profile, 'preview', new Date('2026-12-14'), true)
    assert.match(context, /SYNTHETIC AQSLIM TEST PROFILE/)
    assert.ok(context.includes('Current phase: ' + phase))
    assert.ok(context.includes('AQSLIM ' + phase.toUpperCase() + ' PHASE GUIDE'))
    assert.ok(context.includes(profile.specialInstructions))
    assert.ok(context.includes('Vary the main protein'))
    for (const other of profiles.filter(p => p[0] !== id)) {
      assert.ok(!context.includes('AQSLIM ' + other[1].toUpperCase() + ' PHASE GUIDE'))
    }
    const prompt = buildDailyAQBuddyGuidance({ phase, weekInPhase: 1, planName: phase }).es.buddyPrompt
    assert.match(prompt, /tres platos concretos/i)
    assert.match(prompt, /tres categorías distintas/i)
    assert.match(prompt, /pasos numerados/i)
  })
}

test('preserves the production Jing guard against automatic phase changes', () => {
  const context = buildAQBuddyPortalContext({
    phase: 'Jing', weekInPhase: 1,
    estimatedPhaseChange: '2026-12-03', nextPhase: 'Qi',
    specialInstructions: 'Sin FAST 36 hasta el 2026-12-03.',
  }, 'production', new Date('2026-12-14'))
  assert.match(context, /AQSLIM JING PHASE GUIDE/)
  assert.match(context, /Clinic is the source of truth/)
  assert.doesNotMatch(context, /Estimated phase change:/)
  assert.doesNotMatch(context, /Next phase:/)
  assert.doesNotMatch(context, /Active Clinic instruction:/)
})

test('unknown synthetic IDs cannot silently use a real patient, and editor receives server read-only policy', async () => {
  assert.equal(getBuddyDemoProfile('not-a-profile'), null)
  const [api, phaseTest, route, editor] = await Promise.all([
    readFile(new URL('../app/api/chat/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/my-aqslim/demo/phase-test/page.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../app/api/preview/clinic-plans/route.ts', import.meta.url), 'utf8'),
    readFile(new URL('../app/dashboard/plans/patient-plan-editor.tsx', import.meta.url), 'utf8'),
  ])
  assert.match(api, /syntheticProfile !== undefined && !buddyProfile/)
  assert.match(api, /buddyProfile \? Promise\.resolve\(null\) : getPatientPortalData/)
  assert.match(api, /process.env.VERCEL_ENV !== 'preview' \|\| actor.role !== 'admin'/)
  assert.match(phaseTest, /process.env.VERCEL_ENV !== 'preview' \|\| await getRole\(\) !== 'admin'/)
  assert.match(route, /readOnly: clinicRuntimeMode\(\) === 'candidate'/)
  assert.match(route, /export async function POST[\s\S]*?assertClinicSourceWriteAllowed\(\)/)
  assert.match(route, /export async function PUT[\s\S]*?assertClinicSourceWriteAllowed\(\)/)
  assert.match(editor, /setServerReadOnly\(data.readOnly !== false\)/)
  assert.match(editor, /<fieldset disabled=\{loading \|\| busy \|\| readOnly\}/)
})
