// Route the authenticated, verified server-side actor; never trust a requested role or URL.
export function postSignInDestination(actor: { role: 'admin' | 'patient' } | null): '/dashboard' | '/my-aqslim' {
  return actor?.role === 'admin' ? '/dashboard' : '/my-aqslim'
}
