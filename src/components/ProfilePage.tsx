import { Link, useNavigate } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@better-auth-ui/react'
import { useEffect, useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { ChangePassword } from '@/components/auth/settings/security/change-password'
import { UserProfile } from '@/components/auth/settings/account/user-profile'
import { Passkeys } from '@/components/auth/passkey/passkeys'
import { clearPendingSignIn } from '@/lib/pending-sign-in'
import { BetterAuthUIProvider } from '@/components/BetterAuthUIProvider'

export function ProfilePage() {
  return (
    <div className='min-h-screen bg-[var(--page-bg)] px-4 py-8 text-[var(--ink)] sm:px-8'>
      <main className='mx-auto w-full max-w-3xl'>
        <Link
          to='/'
          className='text-[var(--directory-muted)] underline underline-offset-4'
        >
          Back to your projects
        </Link>
        <h1 className='mt-6 mb-8 font-[family-name:var(--display)] text-3xl font-bold text-[var(--heading)]'>
          Your profile
        </h1>
        <BetterAuthUIProvider redirectTo='/profile'>
          <BetterAuthProfile />
        </BetterAuthUIProvider>
      </main>
    </div>
  )
}

function BetterAuthProfile() {
  // Better Auth UI's session query, not the client's nanostore: sign-in awaits
  // this query before navigating here, while the nanostore can still hold the
  // signed-out value from a "Sign in again" round trip and bounce to sign-in.
  const { data: session, isPending } = useSession(authClient)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [signingOut, setSigningOut] = useState(false)
  useEffect(() => {
    if (session) clearPendingSignIn()
    else if (!isPending) {
      let active = true
      void authClient.getSession().then((result) => {
        if (active && !result.data)
          void navigate({
            href: '/auth/sign-in?redirectTo=%2Fprofile',
            replace: true
          })
      })
      return () => {
        active = false
      }
    }
  }, [isPending, navigate, session])
  if (!session)
    return (
      <p role='status' className='text-[var(--directory-muted)]'>
        Loading your profile…
      </p>
    )
  async function signOut() {
    setSigningOut(true)
    setError('')
    try {
      const result = await authClient.signOut()
      if (result.error) {
        setError('Unable to sign out. Please try again.')
        return
      }
      queryClient.clear()
      await navigate({ to: '/' })
    } catch {
      setError('Unable to sign out. Please try again.')
    } finally {
      setSigningOut(false)
    }
  }
  return (
    <>
      <UserProfile key={session.user.id} />
      <div className='mt-8'>
        <ChangePassword />
      </div>
      <Passkeys className='mt-8' />
      <p className='mt-4 text-sm text-[var(--directory-muted)]'>
        If you lose your passkey, you can still sign in with an email code.
      </p>
      {error && (
        <p role='alert' className='mt-6 text-[var(--error-ink)]'>
          {error}
        </p>
      )}
      <button
        type='button'
        disabled={signingOut}
        onClick={() => void signOut()}
        className='mt-8 rounded-lg border border-[var(--line-strong)] px-5 py-3 text-[var(--ink)] hover:bg-[var(--surface-soft)] disabled:opacity-60'
      >
        {signingOut ? 'Signing out…' : 'Sign out'}
      </button>
    </>
  )
}
