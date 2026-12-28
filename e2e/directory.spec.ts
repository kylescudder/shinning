import { test, expect } from '@playwright/test'

test('signed-out visitors are directed to sign in and cannot read project data', async ({
  browser,
  baseURL
}, info) => {
  const context = await browser.newContext({
    viewport: info.project.use.viewport,
    storageState: { cookies: [], origins: [] }
  })
  try {
    const page = await context.newPage()
    await page.goto(baseURL!)
    await expect(page.locator('#email')).toBeVisible()
    expect(
      (await context.request.get(baseURL + '/api/projects')).status()
    ).toBe(401)
    await expect(page.getByText('getbalm.app', { exact: true })).toHaveCount(0)
    await page.screenshot({
      path: info.outputPath('sign-in.png'),
      fullPage: true
    })
  } finally {
    await context.close()
  }
})

test('import starter projects, search hostnames, filter and download inventory', async ({
  page
}, info) => {
  await page.goto('/')
  await expect(
    page.getByRole('button', { name: 'Add project', exact: true })
  ).toBeEnabled()
  const importButton = page.getByRole('button', {
    name: 'Import starter inventory'
  })
  if (await importButton.isVisible()) await importButton.click()
  await expect(
    page.getByRole('heading', { name: 'Balm', exact: true })
  ).toBeVisible()
  await page.getByRole('searchbox').fill('auth.getbalm.app')
  await expect(page.getByRole('status').first()).toHaveText('1 project')
  const balm = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Balm', exact: true }) })
  await expect(
    balm.getByRole('link', { name: 'GitHub repository' })
  ).toHaveAttribute('href', 'https://github.com/kylescudder/balm')
  await expect(
    balm.getByRole('link', { name: 'auth.getbalm.app', exact: true })
  ).toHaveAttribute('href', 'https://auth.getbalm.app')
  await page.getByRole('searchbox').fill('')
  await page.getByRole('button', { name: 'All hostnames' }).click()
  await page
    .getByLabel('Category', { exact: true })
    .selectOption('infrastructure')
  await expect(page.getByRole('status').first()).toHaveText('14 hostnames')
  await page.getByRole('searchbox').fill('not-a-known-domain')
  await expect(page.getByRole('heading', { name: 'No matches' })).toBeVisible()
  await page.getByRole('button', { name: 'Reset filters' }).click()
  await expect(page.getByRole('status').first()).toHaveText('91 hostnames')
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download inventory' }).click()
  const download = await event
  expect(download.suggestedFilename()).toBe('shinning-inventory.json')
  const stream = await download.createReadStream(),
    chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  expect(JSON.parse(Buffer.concat(chunks).toString())).toHaveLength(28)
  await page.getByRole('button', { name: 'Projects', exact: false }).click()
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: info.outputPath('directory.png'),
    fullPage: true
  })
})

test('create, validate, edit and delete a project with persisted domains and helpful links', async ({
  page
}, info) => {
  const name = `Browser project ${info.project.name}`
  await page.goto('/')
  await page.getByRole('button', { name: 'Add project', exact: true }).click()
  const editor = page.getByRole('dialog')
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor.getByRole('alert')).toHaveText('Name is required.')
  await editor.getByLabel('Project name', { exact: true }).fill(name)
  await editor
    .getByLabel('GitHub repository URL')
    .fill('https://github.com/example/shinning-test')
  await editor
    .getByLabel('Cloudflare tunnel URL')
    .fill('https://dash.cloudflare.com/test-account/tunnels/test-tunnel')
  await editor.getByRole('button', { name: 'Add hostname' }).click()
  await editor
    .getByLabel('Hostname 1', { exact: true })
    .fill('https://invalid.example/path')
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor.getByRole('alert')).toContainText('Enter a hostname')
  await editor
    .getByLabel('Hostname 1', { exact: true })
    .fill('browser.example.test')
  await editor.getByRole('button', { name: 'Add helpful link' }).click()
  await editor.getByLabel('Link label 1', { exact: true }).fill('Service logs')
  await editor
    .getByLabel('Link URL 1', { exact: true })
    .fill('https://logs.example.test')
  await editor.getByRole('heading').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('project-editor.png') })
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor).not.toBeVisible()
  await page.reload()
  await page.getByRole('searchbox').fill(name)
  let card = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
  await expect(
    card.getByRole('link', { name: 'browser.example.test', exact: true })
  ).toBeVisible()
  await expect(
    card.getByRole('link', { name: 'Service logs' })
  ).toHaveAttribute('href', 'https://logs.example.test')
  await card.getByRole('button', { name: `Edit ${name}`, exact: true }).click()
  await editor
    .getByLabel('Project name', { exact: true })
    .fill(name + ' updated')
  await editor
    .getByLabel('Hostname 1', { exact: true })
    .fill('updated.example.test')
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor).not.toBeVisible()
  await page.reload()
  await page.getByRole('searchbox').fill(name)
  card = page.getByRole('article').filter({
    has: page.getByRole('heading', { name: name + ' updated', exact: true })
  })
  await expect(
    card.getByRole('link', { name: 'updated.example.test', exact: true })
  ).toBeVisible()
  await expect(
    card.getByRole('link', { name: 'Cloudflare tunnel' })
  ).toHaveAttribute(
    'href',
    'https://dash.cloudflare.com/test-account/tunnels/test-tunnel'
  )
  await page.screenshot({
    path: info.outputPath('saved-project.png'),
    fullPage: true
  })
  await card
    .getByRole('button', { name: `Edit ${name} updated`, exact: true })
    .click()
  await editor
    .getByRole('button', { name: 'Delete project', exact: true })
    .click()
  await editor.getByRole('button', { name: 'Keep project' }).click()
  await expect(
    editor.getByRole('button', { name: 'Confirm deletion' })
  ).toHaveCount(0)
  await editor
    .getByRole('button', { name: 'Delete project', exact: true })
    .click()
  await editor.getByRole('button', { name: 'Confirm deletion' }).click()
  await expect(editor).not.toBeVisible()
  await page.reload()
  await page.getByRole('searchbox').fill(name)
  await expect(page.getByRole('heading', { name: 'No matches' })).toBeVisible()
  await page.screenshot({
    path: info.outputPath('deleted-project.png'),
    fullPage: true
  })
})

test('profile updates persist and password and passkey controls are available', async ({
  page
}, info) => {
  await page.goto('/profile')
  await expect(
    page.getByRole('heading', { name: 'Your profile' })
  ).toBeVisible()
  const displayName = page.getByLabel('Display name', { exact: true })
  await expect(displayName).toBeVisible()
  await displayName.fill(`Shinning ${info.project.name} tester`)
  await page.getByRole('button', { name: 'Save changes', exact: true }).click()
  await expect(
    page.getByText('Profile updated successfully', { exact: false })
  ).toBeVisible()
  await page.reload()
  await expect(displayName).toHaveValue(`Shinning ${info.project.name} tester`)
  await expect(
    page.getByRole('button', { name: 'Sign out', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Add passkey', exact: false })
  ).toBeVisible()
  await page.screenshot({
    path: info.outputPath('profile.png'),
    fullPage: true
  })
})
