import { getRouteApi, Link, Navigate } from '@tanstack/react-router'
import { Auth } from '@/components/auth/auth'
import { BetterAuthUIProvider } from '@/components/BetterAuthUIProvider'
const routeApi = getRouteApi('/auth/$path')
export function AuthPage() {
  const { path } = routeApi.useParams()
  if (path === 'sign-up')
    return <Navigate to='/auth/$path' params={{ path: 'sign-in' }} replace />
  return (
    <div className='auth-page'>
      <header>
        <Link to='/' className='brand'>
          <img className='brand-icon' src='/favicon.svg' alt='' />
          Shinning
        </Link>
      </header>
      <main className='auth-card'>
        <BetterAuthUIProvider>
          <Auth path={path} />
        </BetterAuthUIProvider>
        {path === 'sign-in' && (
          <p className='auth-note'>
            Signing in for the first time? Use an email code or magic link with
            an approved email address.
          </p>
        )}
      </main>
    </div>
  )
}
