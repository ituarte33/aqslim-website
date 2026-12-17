import { planBelongsToPatient } from '@/lib/patient-portal-policy'
import { patientIsUnavailable } from '@/lib/clinic-patient-administration-policy'
import { auth } from '@clerk/nextjs/server'
import { redirect, notFound } from 'next/navigation'
import { getClienteById, getPlanById } from '@/lib/airtable'
import { getActor } from '@/lib/auth'
import { EditPatientClient } from './edit-patient-client'

export default async function EditPatientPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await auth()
  if (!userId) redirect('/sign-in')

  const actor = await getActor()
  if (actor?.role !== 'admin') notFound()

  const { id } = await params
  const patient = await getClienteById(id)
  if (patientIsUnavailable(patient)) redirect(`/dashboard/${id}`)
  const planId = patient.fields['Plan AQSLIM']?.[0]
  const plan = planId ? await getPlanById(planId).catch(() => null) : null

  if (planId && (!plan || !planBelongsToPatient(plan, patient.id, planId))) notFound()
  return <EditPatientClient patient={patient} plan={plan} canBindOwnAccount={actor.emailVerified === true && actor.email === patient.fields.Email?.trim().toLowerCase()} />
}

