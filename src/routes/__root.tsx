import { createRootRoute } from '@tanstack/react-router'
import styles from '@/auth-theme.css?url'
import directory from '@/styles/global.css?url'
import { RootComponent, RootDocument } from '@/components/RootLayout'
import { NotFoundPage } from '@/components/NotFoundPage'
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Shinning' }
    ],
    links: [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      {
        rel: 'preconnect',
        href: 'https://fonts.gstatic.com',
        crossOrigin: 'anonymous'
      },
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Zilla+Slab:wght@600;700&display=swap'
      },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      { rel: 'stylesheet', href: styles },
      { rel: 'stylesheet', href: directory }
    ]
  }),
  component: RootComponent,
  notFoundComponent: NotFoundPage,
  shellComponent: RootDocument
})
