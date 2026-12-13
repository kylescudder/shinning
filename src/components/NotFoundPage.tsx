import { Link } from '@tanstack/react-router'
export function NotFoundPage() {
  return (
    <div className='auth-page not-found-page'>
      <header>
        <Link to='/' className='brand'>
          <img className='brand-icon' src='/favicon.svg' alt='' />
          Shinning
        </Link>
        <p>Your projects. One place.</p>
      </header>
      <main>
        <h1>This page doesn't exist</h1>
        <p>The address may be mistyped, or the page may have moved.</p>
        <Link to='/' className='primary-button'>
          Back to your projects
        </Link>
      </main>
    </div>
  )
}
