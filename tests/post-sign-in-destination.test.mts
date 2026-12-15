import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { postSignInDestination } from '../lib/post-sign-in-destination.ts'

test('post-login routing uses the authenticated actor, not a user-supplied destination', () => {
  assert.equal(postSignInDestination({role:'admin'}), '/dashboard')
  assert.equal(postSignInDestination({role:'patient'}), '/my-aqslim')
  assert.equal(postSignInDestination(null), '/my-aqslim')
})
test('generic and patient sign-in remain separated; the candidate dashboard cannot create a prospect', async () => {
  const [signIn, continuation, dashboard] = await Promise.all([
    readFile(new URL('../app/sign-in/[[...sign-in]]/page.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../app/auth/continue/page.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../app/dashboard/page.tsx', import.meta.url), 'utf8'),
  ])
  assert.match(signIn, /forceRedirectUrl="\/auth\/continue"/)
  assert.match(continuation, /postSignInDestination\(await getActor\(\)\)/)
  assert.ok(dashboard.indexOf("if (clinicRuntimeMode() === 'candidate') redirect('/my-aqslim')") > 0)
  assert.ok(dashboard.indexOf("if (clinicRuntimeMode() === 'candidate') redirect('/my-aqslim')") < dashboard.indexOf('await createProspecto('))
})
