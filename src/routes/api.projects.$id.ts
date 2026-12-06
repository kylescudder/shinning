import { createFileRoute } from '@tanstack/react-router'
import { handleProjects } from '@/server/project-api'
export const Route = createFileRoute('/api/projects/$id')({
  server: {
    handlers: {
      POST: ({ request }) => handleProjects(request),
      PUT: ({ request }) => handleProjects(request),
      DELETE: ({ request }) => handleProjects(request)
    }
  }
})
