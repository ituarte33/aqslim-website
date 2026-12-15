import { redirect } from 'next/navigation'
import { getActor } from '@/lib/auth'
import { postSignInDestination } from '@/lib/post-sign-in-destination'

export default async function ContinueAfterSignIn() {
  // Existing verified Clerk identity and server-side capabilities remain authoritative.
  redirect(postSignInDestination(await getActor()))
}
