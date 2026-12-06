import { createFileRoute } from '@tanstack/react-router'
import { handleProjects } from '@/server/project-api'
export const Route = createFileRoute('/api/projects')({
  server: {
    handlers: {
      GET: ({ request }) => handleProjects(request),
      POST: ({ request }) => handleProjects(request)
    }
  }
})
