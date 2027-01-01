import type { Download, Page } from '@playwright/test'
import {
  test,
  expect,
  accounts,
  createProject,
  ownerProjects,
  withDatabase
} from './fixtures'

const counted = (page: Page) => page.getByRole('status').first()
const view = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Directory views' })
    // The count badge is hidden on narrow screens.
    .getByRole('button', { name: new RegExp(`^${name}(?: \\d+)?$`) })

async function importStarter(page: Page) {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Give your sites a home.' })
  ).toBeVisible()
  await expect(counted(page)).toHaveText('0 projects')
  await page.getByRole('button', { name: 'Import starter inventory' }).click()
  await expect(
    page.getByText('Starter inventory imported: 28 projects added')
  ).toBeVisible()
  await expect(counted(page)).toHaveText('28 projects')
}

async function downloaded(download: Download) {
  expect(download.suggestedFilename()).toBe('shinning-inventory.json')
  const chunks: Buffer[] = []
  for await (const chunk of (await download.createReadStream())!)
    chunks.push(Buffer.from(chunk))
  return JSON.parse(Buffer.concat(chunks).toString()) as {
    name: string
    domains: unknown[]
  }[]
}

test('starter import fills an empty inventory and importing again keeps your edits', async ({
  page
}, info) => {
  await importStarter(page)
  await view(page, 'All hostnames').click()
  await expect(counted(page)).toHaveText('92 hostnames')
  await view(page, 'Projects').click()
  // Viewport only: the full starter list is taller than the 32,767px limit
  // for full-page screenshots on phones.
  await page.screenshot({ path: info.outputPath('imported.png') })

  // Rename a starter project, then import again.
  await page.getByRole('button', { name: 'Edit Balm', exact: true }).click()
  const editor = page.getByRole('dialog')
  await editor
    .getByLabel('Project name', { exact: true })
    .fill('Balm, renamed by me')
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor).not.toBeVisible()
  // The import button stays available once the directory has projects.
  await page.getByRole('button', { name: 'Import starter inventory' }).click()
  await expect(
    page.getByText('0 projects added, 27 projects refreshed')
  ).toBeVisible()
  await page.reload()
  await expect(counted(page)).toHaveText('28 projects')
  await view(page, 'All hostnames').click()
  await expect(counted(page)).toHaveText('92 hostnames')
  await view(page, 'Projects').click()
  await expect(
    page.getByRole('heading', { name: 'Balm, renamed by me', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Balm', exact: true })
  ).toHaveCount(0)
})

test('search finds projects by name and hostname, and filters narrow the hostname list', async ({
  page
}, info) => {
  await importStarter(page)
  const search = page.getByRole('searchbox', { name: 'Search directory' })
  await search.fill('auth.getbalm.app')
  await expect(counted(page)).toHaveText('1 project')
  const balm = page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Balm', exact: true }) })
  await expect(
    balm.getByRole('link', { name: 'GitHub repository' })
  ).toHaveAttribute('href', 'https://github.com/kylescudder/balm')
  await expect(
    balm.getByRole('link', { name: 'auth.getbalm.app', exact: true })
  ).toHaveAttribute('href', 'https://auth.getbalm.app')
  await search.fill('deadwax club')
  await expect(counted(page)).toHaveText('1 project')
  await expect(
    page.getByRole('heading', { name: 'Deadwax Club', exact: true })
  ).toBeVisible()

  await search.fill('')
  await view(page, 'All hostnames').click()
  await expect(view(page, 'All hostnames')).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(
    page.getByRole('heading', { name: 'All hostnames', level: 1 })
  ).toBeVisible()
  await expect(counted(page)).toHaveText('92 hostnames')
  await page
    .getByLabel('Category', { exact: true })
    .selectOption('infrastructure')
  await expect(counted(page)).toHaveText('14 hostnames')
  await expect(
    page.getByRole('table').getByRole('row').filter({ hasText: 'Herman' })
  ).toHaveCount(2)
  await search.fill('not-a-known-domain')
  await expect(page.getByRole('heading', { name: 'No matches' })).toBeVisible()
  await page.getByRole('button', { name: 'Reset filters' }).click()
  await expect(counted(page)).toHaveText('92 hostnames')
  await expect(search).toHaveValue('')
  await expect(page.getByLabel('Category', { exact: true })).toHaveValue('all')

  await view(page, 'Projects').click()
  await expect(counted(page)).toHaveText('28 projects')
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  // Viewport only: the full starter list is taller than the 32,767px limit
  // for full-page screenshots on phones.
  await page.screenshot({ path: info.outputPath('directory.png') })
})

test('needs attention lists only projects missing a repository or tunnel link', async ({
  page
}) => {
  await page.goto('/')
  await createProject(page, {
    name: 'Fully linked',
    repository: 'https://github.com/example/fully-linked',
    tunnelUrl: 'https://dash.cloudflare.com/example/tunnels/fully-linked'
  })
  await createProject(page, {
    name: 'Missing tunnel',
    repository: 'https://github.com/example/missing-tunnel'
  })
  await createProject(page, {
    name: 'Missing repository',
    tunnelUrl: 'https://dash.cloudflare.com/example/tunnels/missing-repo'
  })
  await page.reload()
  await expect(counted(page)).toHaveText('3 projects')
  await view(page, 'Needs attention').click()
  await expect(view(page, 'Needs attention')).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(counted(page)).toHaveText('2 projects')
  const headings = page
    .getByRole('region', { name: 'Projects' })
    .getByRole('heading', { level: 2 })
  await expect(headings).toHaveText(['Missing repository', 'Missing tunnel'])
  await page.screenshot({ path: test.info().outputPath('needs-attention.png') })
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: 'Missing tunnel' })
      .getByText('Direct tunnel link needed')
  ).toBeVisible()
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: 'Missing repository' })
      .getByText('Repository not recorded')
  ).toBeVisible()

  // Filling in the tunnel link takes the project off the list.
  await page
    .getByRole('button', { name: 'Edit Missing tunnel', exact: true })
    .click()
  const editor = page.getByRole('dialog')
  await editor
    .getByLabel('Cloudflare tunnel URL')
    .fill('https://dash.cloudflare.com/example/tunnels/now-linked')
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor).not.toBeVisible()
  await expect(counted(page)).toHaveText('1 project')
  await expect(headings).toHaveText(['Missing repository'])
  await view(page, 'Projects').click()
  await expect(counted(page)).toHaveText('3 projects')
})

test('download exports every saved project as JSON, whatever the filters', async ({
  page
}) => {
  await importStarter(page)
  await page.getByRole('searchbox', { name: 'Search directory' }).fill('sticky')
  await page.getByLabel('Category', { exact: true }).selectOption('app')
  await expect(counted(page)).toHaveText('1 project')
  await page.screenshot({
    path: test.info().outputPath('filtered-download.png')
  })
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download inventory' }).click()
  const exported = await downloaded(await event)
  const saved = await withDatabase((sql) =>
    ownerProjects(sql, accounts.owner.email)
  )
  expect(exported.map((p) => p.name).sort()).toEqual(
    saved.map((p) => p.name).sort()
  )
  expect(exported).toHaveLength(28)
  expect(exported.reduce((n, p) => n + p.domains.length, 0)).toBe(92)
  for (const p of exported) expect(p).not.toHaveProperty('ownerId')
})

test.describe('when the database is briefly unavailable', () => {
  // Makes the real project table unreachable, so the server's own error
  // handling is under test, then puts it back whatever happens.
  const takeOffline = () =>
    withDatabase((sql) => sql`ALTER TABLE project RENAME TO project_offline`)
  const restore = () =>
    withDatabase(
      (sql) => sql`DO $$ BEGIN
        IF to_regclass('public.project_offline') IS NOT NULL THEN
          ALTER TABLE project_offline RENAME TO project;
        END IF;
      END $$`
    )
  test.afterEach(restore)

  test('loading and saving show an error, keep your draft, and recover on retry', async ({
    page
  }, info) => {
    await page.goto('/')
    await createProject(page, { name: 'Resilient project' })
    await page.reload()
    await expect(counted(page)).toHaveText('1 project')

    // Saving fails: the editor stays open with the change.
    await page
      .getByRole('button', { name: 'Edit Resilient project', exact: true })
      .click()
    const editor = page.getByRole('dialog')
    await editor
      .getByLabel('Project name', { exact: true })
      .fill('Resilient project, edited')
    await takeOffline()
    await editor.getByRole('button', { name: 'Save project' }).click()
    await expect(editor.getByRole('alert')).toHaveText(
      'Unable to save the inventory. Please try again.'
    )
    await expect(
      editor.getByLabel('Project name', { exact: true })
    ).toHaveValue('Resilient project, edited')
    await page.screenshot({ path: info.outputPath('save-failed.png') })

    // Retrying once it's back saves the draft.
    await restore()
    await editor.getByRole('button', { name: 'Save project' }).click()
    await expect(editor).not.toBeVisible()
    await expect(
      page.getByRole('heading', {
        name: 'Resilient project, edited',
        exact: true
      })
    ).toBeVisible()

    // Loading fails: the inventory says so, and Reload inventory recovers.
    await takeOffline()
    await page.reload()
    await expect(page.getByRole('alert')).toHaveText(
      'Unable to load your projects. Please try again.'
    )
    await expect(
      page.getByRole('button', { name: 'Add project', exact: true })
    ).toBeDisabled()
    await page.screenshot({ path: info.outputPath('load-failed.png') })
    await restore()
    await page.getByRole('button', { name: 'Reload inventory' }).click()
    await expect(counted(page)).toHaveText('1 project')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(
      page.getByRole('heading', {
        name: 'Resilient project, edited',
        exact: true
      })
    ).toBeVisible()
  })
})
