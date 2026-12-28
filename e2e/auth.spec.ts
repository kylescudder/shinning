import {
  test,
  expect,
  accounts,
  formReady,
  mail,
  newcomers,
  sessionCookie,
  signIn,
  signedOutContext,
  withDatabase,
  wrongPassword
} from './fixtures'

test.use({ storageState: { cookies: [], origins: [] } })

test('password sign-in returns to the requested page and the session survives a reload', async ({
  page
}, info) => {
  await page.goto('/profile')
  await expect(page).toHaveURL(/\/auth\/sign-in\?redirectTo=%2Fprofile$/)
  await formReady(page)
  await page.getByRole('textbox', { name: 'Email' }).fill(accounts.owner.email)
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(accounts.owner.password)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page).toHaveURL(/\/profile$/)
  await expect(
    page.getByRole('heading', { name: 'Your profile' })
  ).toBeVisible()
  const cookie = await sessionCookie(page.context())
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
  // Seven days, refreshed daily.
  expect(cookie!.expires * 1000 - Date.now()).toBeGreaterThan(6 * 86400_000)

  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Your profile' })
  ).toBeVisible()
  const second = await page.context().newPage()
  await second.goto('/')
  await expect(
    second.getByRole('heading', { name: 'Projects', exact: true })
  ).toBeVisible()
  await second.screenshot({ path: info.outputPath('signed-in.png') })
})

test('an off-site redirect after sign-in stays on Shinning', async ({
  page
}) => {
  await page.goto('/auth/sign-in?redirectTo=%2F%2Fevil.example%2F')
  await formReady(page)
  await page.getByRole('textbox', { name: 'Email' }).fill(accounts.owner.email)
  await page
    .getByRole('textbox', { name: 'Password' })
    .fill(accounts.owner.password)
  await page.getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true })
  ).toBeVisible()
  expect(new URL(page.url()).host).toBe(
    new URL(test.info().project.use.baseURL!).host
  )
})

test('wrong passwords, unknown addresses and accounts without access get no session', async ({
  page
}, info) => {
  const attempt = async (email: string, password: string) => {
    await page.goto('/auth/sign-in')
    await formReady(page)
    await page.getByRole('textbox', { name: 'Email' }).fill(email)
    await page.getByRole('textbox', { name: 'Password' }).fill(password)
    await page.getByRole('button', { name: 'Sign In', exact: true }).click()
    const alert = page.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(page).toHaveURL(/\/auth\/sign-in$/)
    expect(await sessionCookie(page.context())).toBeUndefined()
    return alert
  }
  await expect(await attempt(accounts.owner.email, wrongPassword())).toHaveText(
    'Invalid email or password'
  )
  await expect(await attempt(accounts.unlisted, wrongPassword())).toHaveText(
    'Invalid email or password'
  )
  // The right password for a verified account that isn't on the allowlist.
  await expect(
    await attempt(accounts.outsider.email, accounts.outsider.password)
  ).toHaveText('This account does not have access.')
  // The password field is masked on screen.
  await page.screenshot({ path: info.outputPath('refused.png') })
  await withDatabase(async (sql) => {
    const sessions = await sql`SELECT s.id FROM auth_session s
      JOIN auth_user u ON u.id = s.user_id WHERE u.email = ${accounts.outsider.email}`
    expect(sessions).toHaveLength(0)
  })
  expect(
    (await page.request.get('/api/projects')).status(),
    'no session after refused sign-ins'
  ).toBe(401)
})

test('signing out ends the session, and its old cookie no longer works', async ({
  browser,
  page,
  playwright
}, info) => {
  await signIn(page, accounts.other, '/profile')
  const cookie = await sessionCookie(page.context())
  expect(cookie).toBeDefined()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page).toHaveURL(/\/auth\/sign-in/)
  expect(await sessionCookie(page.context())).toBeUndefined()
  await page.goto('/')
  await expect(page).toHaveURL(/\/auth\/sign-in/)

  // Replaying the signed-out cookie is refused.
  const replay = await playwright.request.newContext({
    baseURL: info.project.use.baseURL,
    extraHTTPHeaders: { cookie: `${cookie!.name}=${cookie!.value}` }
  })
  try {
    expect((await replay.get('/api/projects')).status()).toBe(401)
    expect((await replay.get('/api/profile')).status()).toBe(401)
  } finally {
    await replay.dispose()
  }

  // The header's account menu signs out too.
  const context = await signedOutContext(browser, info)
  try {
    const menuPage = await context.newPage()
    await signIn(menuPage, accounts.other)
    await menuPage.getByRole('button', { name: 'Account' }).click()
    await menuPage.getByRole('menuitem', { name: 'Sign Out' }).click()
    await expect(menuPage).toHaveURL(/\/auth\/sign-in/)
    expect(await sessionCookie(context)).toBeUndefined()
  } finally {
    await context.close()
  }
})

test('an expired or tampered session is treated as signed out', async ({
  page,
  playwright
}, info) => {
  await signIn(page, accounts.other)
  const cookie = (await sessionCookie(page.context()))!
  const token = decodeURIComponent(cookie.value).split('.')[0]

  // A forged signature is refused, and the real cookie still works.
  const forged = await playwright.request.newContext({
    baseURL: info.project.use.baseURL,
    extraHTTPHeaders: {
      cookie: `${cookie.name}=${encodeURIComponent(token + '.' + 'A'.repeat(43) + '=')}`
    }
  })
  try {
    expect((await forged.get('/api/projects')).status()).toBe(401)
  } finally {
    await forged.dispose()
  }
  expect((await page.request.get('/api/projects')).status()).toBe(200)

  await withDatabase(async (sql) => {
    const expired = await sql`UPDATE auth_session
      SET expires_at = now() - interval '1 minute' WHERE token = ${token}
      RETURNING id`
    expect(expired).toHaveLength(1)
  })
  expect((await page.request.get('/api/projects')).status()).toBe(401)
  await page.reload()
  await expect(page).toHaveURL(/\/auth\/sign-in/)
  await page.goto('/profile')
  await expect(page).toHaveURL(/\/auth\/sign-in\?redirectTo=%2Fprofile$/)
})

test('sign-up is closed: its address leads back to sign-in', async ({
  page
}) => {
  await page.goto('/auth/sign-up')
  await expect(page).toHaveURL(/\/auth\/sign-in$/)
  await expect(
    page.getByRole('button', { name: 'Sign In', exact: true })
  ).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveCount(0)
})

test('a first sign-in by email code creates the account; a used code is refused', async ({
  page,
  request
}, info) => {
  const email = newcomers(info).code
  await withDatabase(async (sql) => {
    expect(await sql`SELECT id FROM auth_user WHERE email = ${email}`).toEqual(
      []
    )
  })
  await page.goto('/auth/email-otp')
  await formReady(page)
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByRole('button', { name: 'Send code' }).click()
  await expect(page.getByText(`If ${email} has access`)).toBeVisible()
  const message = await mail.next(request, email)
  const code = message.subject.match(
    /^(\d{6}) is your Shinning sign-in code$/
  )?.[1]
  expect(code, 'a six-digit code in the subject').toBeDefined()
  expect(message.text).toContain(code!)

  // A wrong code first: refused, and the form stays.
  const wrong = code === '000000' ? '111111' : '000000'
  const codeBox = page.getByRole('textbox', { name: 'Code' })
  await codeBox.fill(wrong)
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('alert')).toHaveText(
    'That code could not be verified. Check the code or request a new one.'
  )
  expect(await sessionCookie(page.context())).toBeUndefined()
  await page.screenshot({ path: info.outputPath('wrong-code.png') })

  await codeBox.clear()
  await codeBox.fill(code!)
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true })
  ).toBeVisible()
  await withDatabase(async (sql) => {
    const [user] =
      await sql`SELECT email_verified FROM auth_user WHERE email = ${email}`
    expect(user.email_verified).toBe(true)
  })

  // The same code can't sign in again.
  const replay = await page.request.post('/api/auth/sign-in/email-otp', {
    headers: { origin: info.project.use.baseURL! },
    data: { email, otp: code }
  })
  expect(replay.ok()).toBe(false)
})

test('a magic link signs in once; an unlisted address gets the same answer and no email', async ({
  browser,
  page,
  request
}, info) => {
  await page.goto('/auth/magic-link')
  await formReady(page)
  await page.getByRole('textbox', { name: 'Email' }).fill(accounts.unlisted)
  await page.getByRole('button', { name: 'Send Magic Link' }).click()
  await expect(page).toHaveURL(/\/auth\/magic-link-sent$/)
  await expect(page.getByText('Check your email')).toBeVisible()
  // Sign-up is closed, so the page offers none.
  await expect(page.getByRole('link', { name: /sign up/i })).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('link-sent.png') })

  const email = newcomers(info).link
  await page.goto('/auth/magic-link')
  await formReady(page)
  await page.getByRole('textbox', { name: 'Email' }).fill(email)
  await page.getByRole('button', { name: 'Send Magic Link' }).click()
  await expect(page).toHaveURL(/\/auth\/magic-link-sent$/)
  const message = await mail.next(request, email)
  expect(await mail.inbox(request, accounts.unlisted)).toEqual([])
  expect(message.subject).toBe('Your Shinning sign-in link')
  const link = message.text.match(
    /https?:\/\/\S+\/api\/auth\/magic-link\/verify\S+/
  )?.[0]
  expect(link, 'a sign-in link to this site').toBeDefined()
  expect(new URL(link!).origin).toBe(new URL(info.project.use.baseURL!).origin)

  await page.goto(link!)
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true })
  ).toBeVisible()
  expect(await sessionCookie(page.context())).toBeDefined()

  // Opened again, elsewhere: no session.
  const context = await signedOutContext(browser, info)
  try {
    const replay = await context.newPage()
    await replay.goto(link!)
    await replay.goto('/')
    await expect(replay).toHaveURL(/\/auth\/sign-in/)
    expect(await sessionCookie(context)).toBeUndefined()
  } finally {
    await context.close()
  }
})

test('while email delivery fails, the form still answers generically and nothing is sent', async ({
  page,
  request
}, info) => {
  // Sign-in emails go out in the background, so the page can't report a
  // Brevo failure (a known, accepted limitation). Nothing must be recorded.
  const email = newcomers(info).code
  const before = (await mail.inbox(request, email)).length
  await mail.fail(request, true)
  try {
    await page.goto('/auth/email-otp')
    await formReady(page)
    await page.getByRole('textbox', { name: 'Email' }).fill(email)
    await page.getByRole('button', { name: 'Send code' }).click()
    await expect(page.getByText(`If ${email} has access`)).toBeVisible()
  } finally {
    await mail.fail(request, false)
  }
  expect(await mail.inbox(request, email)).toHaveLength(before)
  expect(await sessionCookie(page.context())).toBeUndefined()
})
