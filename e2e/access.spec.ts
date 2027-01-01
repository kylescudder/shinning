import {
  test,
  expect,
  accounts,
  createProject,
  ownerProjects,
  sameSite,
  signIn,
  signedOutContext,
  withDatabase,
  wrongPassword
} from './fixtures'

const project = {
  name: 'Owner only project',
  description: '',
  category: 'app',
  repository: null,
  tunnelUrl: null,
  hosting: 'Herman',
  notes: '',
  resources: [],
  domains: [{ hostname: 'owner-only.example.test', purpose: 'Website' }]
}

test('signed-out visitors are sent to sign in and every inventory and profile endpoint refuses them', async ({
  browser
}, info) => {
  const context = await signedOutContext(browser, info)
  try {
    const page = await context.newPage()
    await page.goto('/')
    await expect(page).toHaveURL(/\/auth\/sign-in$/)
    await expect(page.getByRole('textbox', { name: 'Email' })).toBeVisible()
    await expect(page.getByText('Owner only project')).toHaveCount(0)
    await page.goto('/profile')
    await expect(page).toHaveURL(/\/auth\/sign-in\?redirectTo=%2Fprofile$/)
    await page.screenshot({
      path: info.outputPath('sign-in.png'),
      fullPage: true
    })

    const api = context.request
    const id = 'any-project-id'
    const write = { headers: sameSite, data: { ...project, version: 1 } }
    for (const [method, path, options] of [
      ['GET', '/api/projects', {}],
      ['GET', `/api/projects/${id}/cd-runs`, {}],
      ['POST', '/api/projects', write],
      ['POST', '/api/projects/import', { headers: sameSite, data: {} }],
      ['PUT', `/api/projects/${id}`, write],
      ['DELETE', `/api/projects/${id}`, write],
      ['GET', '/api/profile', {}],
      ['GET', '/api/profile/avatar', {}],
      [
        'PUT',
        '/api/profile/avatar',
        {
          headers: { ...sameSite, 'content-type': 'image/png' },
          data: Buffer.from('not checked before sign-in')
        }
      ],
      ['DELETE', '/api/profile/avatar', { headers: sameSite }]
    ] as const) {
      const response = await api.fetch(path, { method, ...options })
      expect(response.status(), `${method} ${path}`).toBe(401)
      expect(response.headers()['cache-control'], `${method} ${path}`).toBe(
        'no-store'
      )
      expect(
        (await response.json()).error,
        `${method} ${path} explains`
      ).toBeTruthy()
    }
    const session = await (await api.get('/api/auth/get-session')).json()
    expect(session).toBeNull()
  } finally {
    await context.close()
  }
})

test('auth endpoints outside the sign-in methods in use are not exposed', async ({
  request
}) => {
  for (const [method, path] of [
    ['POST', '/api/auth/sign-up/email'],
    ['GET', '/api/auth/list-sessions'],
    ['POST', '/api/auth/delete-user'],
    ['POST', '/api/auth/change-email'],
    ['GET', '/api/auth/ok']
  ] as const) {
    const response = await request.fetch(path, {
      method,
      headers: sameSite,
      ...(method === 'POST'
        ? {
            data: {
              email: 'someone@example.test',
              password: wrongPassword(),
              name: 'Someone'
            }
          }
        : {})
    })
    expect(response.status(), `${method} ${path}`).toBe(404)
  }
})

test('cross-site writes are refused even with a valid session', async ({
  page
}) => {
  await page.goto('/')
  const id = await createProject(page, project)
  const evil = { origin: 'https://evil.example' }
  for (const [method, path, data] of [
    ['POST', '/api/projects', project],
    ['POST', '/api/projects/import', {}],
    ['PUT', `/api/projects/${id}`, { ...project, name: 'Changed', version: 1 }],
    ['DELETE', `/api/projects/${id}`, { version: 1 }]
  ] as const) {
    const response = await page.request.fetch(path, {
      method,
      headers: evil,
      data
    })
    expect(response.status(), `${method} ${path}`).toBe(403)
  }
  await withDatabase(async (sql) => {
    expect(await ownerProjects(sql, accounts.owner.email)).toEqual([
      { id, name: 'Owner only project', version: 1 }
    ])
  })
})

test('another account cannot see, change or delete your projects', async ({
  browser,
  page
}, info) => {
  await page.goto('/')
  const id = await createProject(page, project)
  const context = await signedOutContext(browser, info)
  try {
    const intruder = await context.newPage()
    await signIn(intruder, accounts.other)
    await expect(intruder.getByRole('status').first()).toHaveText('0 projects')
    await expect(
      intruder.getByRole('heading', { name: 'Give your sites a home.' })
    ).toBeVisible()
    await expect(intruder.getByText('owner-only.example.test')).toHaveCount(0)
    expect(await (await intruder.request.get('/api/projects')).json()).toEqual(
      []
    )
    // Even with the right id and version.
    const change = await intruder.request.put(`/api/projects/${id}`, {
      headers: sameSite,
      data: { ...project, name: 'Taken over', version: 1 }
    })
    expect(change.status()).toBe(409)
    const remove = await intruder.request.delete(`/api/projects/${id}`, {
      headers: sameSite,
      data: { version: 1 }
    })
    expect(remove.status()).toBe(409)
    // Importing the starter inventory touches only the intruder's own.
    expect(
      (
        await intruder.request.post('/api/projects/import', {
          headers: sameSite,
          data: {}
        })
      ).status()
    ).toBe(200)
  } finally {
    await context.close()
  }
  await page.reload()
  await expect(page.getByRole('status').first()).toHaveText('1 project')
  await expect(
    page.getByRole('heading', { name: 'Owner only project', exact: true })
  ).toBeVisible()
  await withDatabase(async (sql) => {
    expect(await ownerProjects(sql, accounts.owner.email)).toEqual([
      { id, name: 'Owner only project', version: 1 }
    ])
  })
})

test('losing a verified, allowlisted address revokes access on the next request', async ({
  browser
}, info) => {
  const context = await signedOutContext(browser, info)
  const removed = `removed-${accounts.other.email}`
  try {
    const page = await context.newPage()
    await signIn(page, accounts.other)
    await expect(page.getByRole('status').first()).toHaveText('0 projects')

    const refused = async (why: string) => {
      await page.reload()
      const alert = page.getByRole('alert')
      await expect(alert, why).toContainText(
        'This account does not have access.'
      )
      await expect(
        alert.getByRole('link', { name: 'Sign in with an approved account' })
      ).toBeVisible()
      await expect(
        page.getByRole('button', { name: 'Add project', exact: true })
      ).toBeDisabled()
      for (const path of [
        '/api/projects',
        '/api/profile',
        '/api/profile/avatar'
      ])
        expect((await page.request.get(path)).status(), `${why}: ${path}`).toBe(
          403
        )
    }

    // The address is no longer verified.
    await withDatabase(
      (sql) =>
        sql`UPDATE auth_user SET email_verified = false WHERE email = ${accounts.other.email}`
    )
    await refused('unverified')
    await page.screenshot({ path: info.outputPath('revoked.png') })

    // The address is no longer on the allowlist.
    await withDatabase(
      (sql) =>
        sql`UPDATE auth_user SET email_verified = true, email = ${removed} WHERE email = ${accounts.other.email}`
    )
    await refused('not on the allowlist')

    // Restored: the same session works again.
    await withDatabase(
      (sql) =>
        sql`UPDATE auth_user SET email = ${accounts.other.email} WHERE email = ${removed}`
    )
    await page.reload()
    await expect(page.getByRole('status').first()).toHaveText('0 projects')
    await expect(page.getByRole('alert')).toHaveCount(0)
  } finally {
    await withDatabase(
      (sql) =>
        sql`UPDATE auth_user SET email = ${accounts.other.email}, email_verified = true WHERE email IN (${removed}, ${accounts.other.email})`
    )
    await context.close()
  }
})
