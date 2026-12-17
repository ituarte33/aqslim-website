import 'server-only'
import { uniqueVerifiedPatient } from './clinic-patient-workflow'
import { patientIsUnavailable, patientPortalPaused } from './clinic-patient-administration-policy'

import { cache } from 'react'
import { currentUser } from '@clerk/nextjs/server'
import { getClienteById, getClientesByEmail, type Cliente } from '@/lib/airtable'
import { evaluateAiEntitlementAccess } from '@/lib/ai-entitlement-access'
import {
  AuthorizationError,
  assertPatientOwnership,
  assertRoleCapability,
  capabilitiesForRole,
  resolveAuthenticatedPatientScope,
  type AppRole,
  type Capability,
} from '@/lib/authorization-policy'
import {
  ACTIVE_PILOT_FEATURES,
  pilotAccessFromMetadata,
  type PilotFeature,
} from '@/lib/pilot-policy'
import { canReviewSyntheticPreview } from '@/lib/nutrition/synthetic-preview-policy'
import { isP5FounderCanaryIdentity } from '@/lib/p5-founder-canary-policy'

const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? '')
  .split(',')
  .map(e => e.trim().toLowerCase())
  .filter(Boolean)

export type AuthenticatedActor = {
  clerkUserId: string
  email: string
  emailVerified?: boolean
  role: AppRole
  capabilities: ReadonlySet<Capability>
  boundPatientId: string | null
  rawPlan: unknown
  shadowPilotFeatures: ReadonlySet<PilotFeature> | null
}

function primaryEmail(user: NonNullable<Awaited<ReturnType<typeof currentUser>>>): string | null {
  // Neither email-based record matching nor permission elevation may rely on
  // an unverified or non-primary address, even if Clerk has a session.
  const selected = user.emailAddresses.find(address => address.id === user.primaryEmailAddressId)
  if (selected?.verification?.status !== 'verified') return null
  return selected.emailAddress?.trim().toLowerCase() || null
}

function shadowPilotFeaturesFor(
  user: NonNullable<Awaited<ReturnType<typeof currentUser>>>,
  email: string,
  role: AppRole,
): ReadonlySet<PilotFeature> | null {
  const metadataAccess = pilotAccessFromMetadata(user.privateMetadata)
  if (metadataAccess) return metadataAccess.enabledFeatures

  const previewReviewer = canReviewSyntheticPreview({
    role,
    email,
    environment: {
      VERCEL_ENV: process.env.VERCEL_ENV,
      VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
      MYAQ_PREVIEW_REVIEWER_EMAILS: process.env.MYAQ_PREVIEW_REVIEWER_EMAILS,
    },
  })

  return previewReviewer ? new Set(ACTIVE_PILOT_FEATURES) : null
}

export const getActor = cache(async (): Promise<AuthenticatedActor | null> => {
  const user = await currentUser()
  if (!user) return null
  const email = primaryEmail(user)
  if (!email) return null
  const role: AppRole = ADMIN_EMAILS.includes(email) ? 'admin' : 'patient'
  const metadataPatientId = user.privateMetadata?.aqslimPatientId
  let boundPatientId = typeof metadataPatientId === 'string' && metadataPatientId.trim()
    ? metadataPatientId.trim()
    : null

  // An administrator's Clinic session must never impersonate another patient.
  if (role === 'admin' && boundPatientId) {
    try {
      const matches = await getClientesByEmail(email)
      if (!uniqueVerifiedPatient(email, true, boundPatientId, matches) || patientIsUnavailable(matches[0])) boundPatientId = null
    } catch { boundPatientId = null }
  }

  const founderCanaryIdentity = isP5FounderCanaryIdentity({
    email,
    environment: {
      VERCEL_ENV: process.env.VERCEL_ENV,
      VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
      MYAQ_P5_FOUNDER_CANARY: process.env.MYAQ_P5_FOUNDER_CANARY,
    },
  })

  // A patient may complete a qualifying clinic visit before ever creating a Clerk account.
  // If no explicit metadata binding exists, reuse the portal's governed unique-email identity
  // resolution so entitlement can bind to the stable Airtable patient record. Zero or duplicate
  // matches fail closed. Admin identities never use this fallback except the exact Founder identity
  // inside the isolated P5 Preview canary.
  if ((role === 'patient' || founderCanaryIdentity) && !boundPatientId) {
    try {
      const matches = await getClientesByEmail(email)
      boundPatientId = resolveAuthenticatedPatientScope({
        role,
        boundPatientId: null,
        matchingPatientIds: matches.map(patient => patient.id),
      })
    } catch {
      boundPatientId = null
    }
  }

  return {
    clerkUserId: user.id,
    email,
    emailVerified: user.emailAddresses.some(address => address.id === user.primaryEmailAddressId
      && address.emailAddress.trim().toLowerCase() === email && address.verification?.status === 'verified'),
    role,
    capabilities: capabilitiesForRole(role),
    boundPatientId,
    rawPlan: user.privateMetadata?.plan,
    shadowPilotFeatures: shadowPilotFeaturesFor(user, email, role),
  }
})

export async function requireActor(): Promise<AuthenticatedActor> {
  const actor = await getActor()
  if (!actor) throw new AuthorizationError('UNAUTHENTICATED')
  return actor
}

export async function requireCapability(capability: Capability): Promise<AuthenticatedActor> {
  const actor = await requireActor()
  assertRoleCapability(actor.role, capability)
  if (actor.role === 'patient' && actor.boundPatientId) {
    // A linked inactive/paused patient must not get an alternative self-service API path.
    await getOwnPatient()
  }

  if (capability === 'buddy:chat') {
    const access = await evaluateAiEntitlementAccess({
      clerkUserId: actor.clerkUserId,
      capability: 'buddy:chat',
      currentAccessAllowed: true,
      rawPlan: actor.rawPlan,
      hasPilotAccess: actor.shadowPilotFeatures !== null,
      pilotFeatures: actor.shadowPilotFeatures ?? undefined,
      authenticatedPatientRecordId: actor.boundPatientId,
    })
    if (!access.allowed) throw new AuthorizationError('FORBIDDEN')
  }

  return actor
}

export const getOwnPatient = cache(async (): Promise<Cliente> => {
  const actor = await requireActor()
  const matches = actor.boundPatientId ? [] : await getClientesByEmail(actor.email)
  const patientId = resolveAuthenticatedPatientScope({
    role: actor.role,
    boundPatientId: actor.boundPatientId,
    matchingPatientIds: matches.map(patient => patient.id),
  })
  const patient = actor.boundPatientId
    ? await getClienteById(patientId)
    : matches[0]
  if (!patient || patient.id !== patientId) throw new AuthorizationError('PATIENT_NOT_FOUND')
  if (patientIsUnavailable(patient) || patientPortalPaused(patient)) throw new AuthorizationError('FORBIDDEN')
  return patient
})

export async function requireOwnPatient(capability: Capability): Promise<Cliente> {
  await requireCapability(capability)
  return getOwnPatient()
}

export async function requirePatientOwnership(
  requestedPatientId: string,
  capability: Capability,
): Promise<Cliente> {
  const patient = await requireOwnPatient(capability)
  assertPatientOwnership(patient.id, requestedPatientId)
  return patient
}

export async function isOwnPatientPortalPaused(): Promise<boolean> {
  const actor = await getActor()
  if (!actor?.boundPatientId) return false
  const patient = await getClienteById(actor.boundPatientId)
  return patient.id !== actor.boundPatientId || patientIsUnavailable(patient) || patientPortalPaused(patient)
}

export async function getRole(): Promise<AppRole> {
  return (await getActor())?.role ?? 'patient'
}

export async function getUserEmail(): Promise<string | null> {
  return (await getActor())?.email ?? null
}

export { AuthorizationError }

