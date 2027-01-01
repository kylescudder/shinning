import { Link } from '@tanstack/react-router'
export function NotFoundPage() {
  return (
    <div className='auth-page not-found-page'>
      <header>
        <Link to='/' className='brand'>
          <img className='brand-icon' src='/favicon.svg' alt='' />
          Shinning
        </Link>
      </header>
      <main>
        <h1>This page doesn't exist</h1>
        <p>Check the address or go back to your projects.</p>
        <Link to='/' className='primary-button'>
          Back to your projects
        </Link>
      </main>
    </div>
  )
}
