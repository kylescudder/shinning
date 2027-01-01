import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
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
  withDatabase
} from './fixtures'

test('profile names persist, and password and passkey controls are available', async ({
  page
}, info) => {
  await page.goto('/profile')
  await expect(
    page.getByRole('heading', { name: 'Your profile' })
  ).toBeVisible()
  const displayName = page.getByLabel('Display name', { exact: true })
  await expect(displayName).toBeVisible()
  await displayName.fill(`Shinning ${info.project.name} tester`)
  await page.getByLabel('First name', { exact: true }).fill('Test')
  await page.getByLabel('Last name', { exact: true }).fill(info.project.name)
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(
    page.getByText('Profile updated successfully', { exact: false })
  ).toBeVisible()
  await page.reload()
  await expect(displayName).toHaveValue(`Shinning ${info.project.name} tester`)
  await expect(page.getByLabel('First name', { exact: true })).toHaveValue(
    'Test'
  )
  await expect(page.getByLabel('Last name', { exact: true })).toHaveValue(
    info.project.name
  )
  await expect(page.getByLabel('Verified email')).toHaveValue(
    accounts.owner.email
  )
  await expect(
    page.getByRole('button', { name: 'Update password', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Add passkey', exact: false })
  ).toBeVisible()
  await page.getByRole('link', { name: 'Back to your projects' }).click()
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Account' }).click()
  await page.getByRole('menuitem', { name: 'Profile' }).click()
  await expect(page).toHaveURL(/\/profile$/)
  await page.screenshot({
    path: info.outputPath('profile.png'),
    fullPage: true
  })
})

test('a profile photo can be uploaded, replaced and removed; a non-image is refused', async ({
  page
}, info) => {
  const photo = (background: string) =>
    sharp({ create: { width: 640, height: 480, channels: 3, background } })
      .png()
      .toBuffer()
  const stored = () =>
    withDatabase(async (sql) => {
      const [row] = await sql`SELECT p.avatar_version AS version
        FROM user_profile p JOIN auth_user u ON u.id = p.user_id
        WHERE u.email = ${accounts.owner.email}`
      return (row?.version as number | null | undefined) ?? null
    })
  await withDatabase(
    (sql) => sql`DELETE FROM user_profile WHERE user_id =
      (SELECT id FROM auth_user WHERE email = ${accounts.owner.email})`
  )
  await page.goto('/profile')
  await expect(
    page.getByRole('heading', { name: 'Your profile' })
  ).toBeVisible()
  const input = page.locator('input[type="file"]')
  const avatar = page.locator('img[src*="/api/profile/avatar"]')

  await input.setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: await photo('#2e7d4f')
  })
  await expect(page.getByText('Avatar changed successfully')).toBeVisible()
  await expect(avatar.first()).toBeVisible()
  const first = await stored()
  expect(first).not.toBeNull()
  const image = await page.request.get('/api/profile/avatar')
  expect(image.headers()['content-type']).toBe('image/jpeg')
  const meta = await sharp(await image.body()).metadata()
  expect([meta.width, meta.height]).toEqual([256, 256])

  await input.setInputFiles({
    name: 'replacement.png',
    mimeType: 'image/png',
    buffer: await photo('#284ca8')
  })
  await expect(page.getByText('Avatar changed successfully')).toHaveCount(1)
  await expect.poll(stored).not.toBe(first)
  await page.reload()
  await expect(avatar.first()).toBeVisible()
  await page.screenshot({ path: info.outputPath('profile-photo.png') })

  await input.setInputFiles({
    name: 'notes.png',
    mimeType: 'image/png',
    buffer: Buffer.from('this is not an image')
  })
  await expect(
    page.getByText("Couldn't upload this image. Try another image.")
  ).toBeVisible()
  expect(await stored()).not.toBeNull()

  await page.getByRole('button', { name: 'Change avatar' }).click()
  await page.getByRole('menuitem', { name: 'Delete avatar' }).click()
  await expect(page.getByText('Avatar deleted successfully')).toBeVisible()
  await expect(avatar).toHaveCount(0)
  expect((await page.request.get('/api/profile/avatar')).status()).toBe(404)
  await page.reload()
  await expect(avatar).toHaveCount(0)
})

test('an account created by email code can set a password from Profile and sign in with it', async ({
  browser,
  playwright,
  request
}, info) => {
  const email = newcomers(info).code
  const context = await signedOutContext(browser, info)
  try {
    const page = await context.newPage()
    // Email code sign-in (the account may already exist from auth.spec.ts).
    await page.goto('/auth/email-otp?redirectTo=%2Fprofile')
    await formReady(page)
    const sent = (await mail.inbox(request, email)).length
    await page.getByRole('textbox', { name: 'Email' }).fill(email)
    await page.getByRole('button', { name: 'Send code' }).click()
    const code = (await mail.next(request, email, sent)).subject.slice(0, 6)
    await page.getByRole('textbox', { name: 'Code' }).fill(code)
    await page.getByRole('button', { name: 'Verify code' }).click()
    await expect(page).toHaveURL(/\/profile$/)

    // With no password yet, Profile offers the reset email.
    await withDatabase(
      (sql) => sql`DELETE FROM auth_account WHERE provider_id = 'credential'
        AND user_id = (SELECT id FROM auth_user WHERE email = ${email})`
    )
    await page.reload()
    await expect(
      page.getByText("You don't have a password yet.", { exact: false })
    ).toBeVisible()
    // The code email used this address's one-a-minute allowance; a reset
    // request inside that minute is silently dropped (server/auth.test.ts
    // covers the cooldown). Start the next minute now.
    await withDatabase((sql) => sql`TRUNCATE auth_email_limit`)
    await page.getByRole('button', { name: 'Send reset link' }).click()
    const message = await mail.next(request, email, sent + 1)
    expect(message.subject).toBe('Set your Shinning password')
    const link = message.text.match(
      /https?:\/\/\S+\/api\/auth\/reset-password\/\S+/
    )?.[0]
    expect(link, 'a reset link to this site').toBeDefined()

    const password = randomBytes(18).toString('base64url')
    const codeSession = (await sessionCookie(context))!
    await page.goto(link!)
    await expect(page).toHaveURL(/\/auth\/reset-password/)
    await formReady(page)
    await page.getByRole('textbox', { name: 'Password' }).fill(password)
    await page.getByRole('button', { name: 'Reset Password' }).click()
    await expect(page).toHaveURL(/\/auth\/sign-in/)

    // Setting the password signed out the email-code session.
    const stale = await playwright.request.newContext({
      baseURL: info.project.use.baseURL,
      extraHTTPHeaders: {
        cookie: `${codeSession.name}=${codeSession.value}`
      }
    })
    try {
      expect((await stale.get('/api/projects')).status()).toBe(401)
    } finally {
      await stale.dispose()
    }

    // The new password signs in, and the emailed link can't be used again.
    await context.clearCookies()
    await signIn(page, { email, password })
    const token = new URL(link!).pathname.split('/').at(-1)
    const replay = await page.request.post('/api/auth/reset-password', {
      headers: { origin: info.project.use.baseURL! },
      data: { token, newPassword: randomBytes(18).toString('base64url') }
    })
    expect(replay.ok()).toBe(false)
  } finally {
    await context.close()
  }
})
