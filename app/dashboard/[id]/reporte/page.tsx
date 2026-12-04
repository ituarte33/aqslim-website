import { auth } from '@clerk/nextjs/server'
import { redirect, notFound } from 'next/navigation'
import { getClienteById, getConsultasForPatient } from '@/lib/airtable'
import { requireCapability } from '@/lib/auth'
import { PatientProgressReport } from './patient-progress-report'

export default async function PatientReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { userId } = await auth()
  if (!userId) redirect('/sign-in')
  await requireCapability('patients:read:any')
  const { id } = await params
  const patient = await getClienteById(id).catch(() => null)
  if (!patient) notFound()
  const consultations = await getConsultasForPatient(patient).catch(() => [])
  return <PatientProgressReport patient={patient} consultations={consultations} />
}