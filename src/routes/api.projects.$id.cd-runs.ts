import { createFileRoute } from '@tanstack/react-router'
import { handleProjects } from '@/server/project-api'

export const Route = createFileRoute('/api/projects/$id/cd-runs')({
  server: { handlers: { GET: ({ request }) => handleProjects(request) } }
})
