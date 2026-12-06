import { test, expect } from 'bun:test'
import { createProjectHandler } from '../src/server/project-handler'
test('signed-out requests cannot read the inventory', async () => {
  const handle = createProjectHandler({} as never, {
    origin: 'http://localhost:4321',
    allowedEmails: ['owner@example.test'],
    getSession: async () => null
  })
  const response = await handle(
    new Request('http://localhost:4321/api/projects')
  )
  expect(response.status).toBe(401)
})
