import { ClinicWriteStatusProvider } from './clinic-write-status'
import { clinicRuntimeMode, clinicWritesPaused, isMariaPlanLabEnabled } from '@/lib/clinic-runtime-policy'

export default function DashboardLayout({children}:{children:React.ReactNode}) {
  const candidate = clinicRuntimeMode()==='candidate'
  return <ClinicWriteStatusProvider status={{readOnly:candidate || clinicWritesPaused(),candidate,mariaLab:isMariaPlanLabEnabled()}}>{children}</ClinicWriteStatusProvider>
}
