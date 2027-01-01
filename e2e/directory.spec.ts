import type { Download, Page } from '@playwright/test'
import originalStarter from './fixtures/original-starter.json' with { type: 'json' }
import {
  test,
  expect,
  accounts,
  createProject,
  ownerProjects,
  withDatabase
} from './fixtures'

const counted = (page: Page) => page.getByRole('status').first()
const updateProjects = (page: Page) =>
  page.getByRole('button', { name: 'Update projects', exact: true })
const view = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Directory views' })
    // The count badge is hidden on narrow screens.
    .getByRole('button', { name: new RegExp(`^${name}(?: \\d+)?$`) })

async function importStarter(page: Page) {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'No projects yet' })
  ).toBeVisible()
  await expect(counted(page)).toHaveText('0 projects')
  await expect(page.getByText(/28 projects and 92 hostnames/)).toBeVisible()
  await expect(
    page.getByRole('button', { name: /Reload projects|Update projects/ })
  ).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('empty-projects.png') })
  await page.getByRole('button', { name: 'Import 28 projects' }).click()
  await expect(page.getByText('Added 28 projects.')).toBeVisible()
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

test('the original six projects upgrade to the full inventory and survive reload', async ({
  page
}, info) => {
  // Recreate the starter rows from 83eea96 for the disposable account.
  await withDatabase(async (sql) => {
    const [owner] =
      await sql`SELECT id FROM auth_user WHERE email = ${accounts.owner.email}`
    for (const { id, domains, tunnelUrl, ...project } of originalStarter) {
      const projectId = `${owner.id}-starter-${id}`
      await sql`INSERT INTO project ${sql({
        ...project,
        id: projectId,
        owner_id: owner.id,
        tunnel_url: tunnelUrl
      })}`
      await sql`INSERT INTO domain ${sql(
        domains.map((domain) => ({
          ...domain,
          project_id: projectId,
          id: crypto.randomUUID()
        }))
      )}`
    }
  })
  await page.goto('/')
  await expect(counted(page)).toHaveText('6 projects')
  await view(page, 'All hostnames').click()
  await expect(counted(page)).toHaveText('16 hostnames')
  await view(page, 'Projects').click()
  await expect(
    page.getByRole('button', { name: /Import projects|Reload projects/ })
  ).toHaveCount(0)
  await expect(updateProjects(page)).toBeEnabled()
  await page.screenshot({ path: info.outputPath('before-update.png') })
  const reloaded = page.waitForResponse(
    (response) =>
      response.request().method() === 'GET' &&
      new URL(response.url()).pathname === '/api/projects'
  )
  await updateProjects(page).click()
  await expect(
    page.getByText('Added 22 projects and refreshed 6.')
  ).toBeVisible()
  expect(await (await reloaded).json()).toHaveLength(28)
  await expect(counted(page)).toHaveText('28 projects')
  await page.screenshot({ path: info.outputPath('upgraded.png') })
  await updateProjects(page).click()
  await expect(page.getByText('Refreshed 28 projects.')).toBeVisible()
  await page.reload()
  await expect(counted(page)).toHaveText('28 projects')
  await view(page, 'All hostnames').click()
  await expect(counted(page)).toHaveText('92 hostnames')
  await expect(
    page.getByRole('link', { name: 'www.deadwaxclub.app', exact: true })
  ).toBeVisible()
})

test('updating restores missing imports and keeps edited and manually added projects', async ({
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
  await page.getByRole('button', { name: 'Edit Moss', exact: true }).click()
  await editor
    .getByRole('button', { name: 'Delete project', exact: true })
    .click()
  await expect(editor.getByText(/Update projects will restore/)).toBeVisible()
  await editor.getByRole('button', { name: 'Confirm deletion' }).click()
  await expect(counted(page)).toHaveText('27 projects')
  // An entry added in another tab should appear when this tab updates.
  await createProject(page, { name: 'My own project' })
  await updateProjects(page).click()
  await expect(
    page.getByText('Added 1 project and refreshed 26.')
  ).toBeVisible()
  await expect(counted(page)).toHaveText('29 projects')
  await expect(
    page.getByRole('heading', { name: 'My own project' })
  ).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Moss', exact: true })
  ).toBeVisible()
  await page.reload()
  await expect(counted(page)).toHaveText('29 projects')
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
  await expect(
    balm.getByRole('link', { name: /Cloudflare DNS/ })
  ).toHaveAttribute(
    'href',
    'https://dash.cloudflare.com/?to=/:account/getbalm.app/dns/records'
  )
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

test('the missing links view lists only projects missing a repository or tunnel link', async ({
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
  await view(page, 'Missing links').click()
  await expect(view(page, 'Missing links')).toHaveAttribute(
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
      .getByText('No Cloudflare tunnel link')
  ).toBeVisible()
  await expect(
    page
      .getByRole('article')
      .filter({ hasText: 'Missing repository' })
      .getByText('No GitHub repository link')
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
  await page.getByRole('button', { name: 'Edit Missing repository' }).click()
  await editor
    .getByLabel('GitHub repository URL')
    .fill('https://github.com/example/repo')
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(
    page.getByRole('heading', { name: 'All projects have both links' })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reset filters' })).toHaveCount(
    0
  )
  await view(page, 'All hostnames').click()
  await expect(
    page.getByRole('heading', { name: 'No hostnames yet' })
  ).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await view(page, 'Projects').click()
  await expect(counted(page)).toHaveText('3 projects')
})

test('projects link to their host’s tunnel, and sites hosted elsewhere are not missing one', async ({
  page
}, info) => {
  await importStarter(page)
  const card = (name: string) =>
    page
      .getByRole('article')
      .filter({ has: page.getByRole('heading', { name, exact: true }) })
  const tunnel = (name: string) =>
    card(name).getByRole('link', { name: 'Cloudflare tunnel' })
  const missing = (name: string) =>
    card(name).getByText('No Cloudflare tunnel link')
  const hostLink = 'https://dash.cloudflare.com/example/tunnels/forge'

  await expect(tunnel('Listarr')).toHaveAttribute('href', hostLink)
  await expect(missing('Listarr')).toHaveCount(0)
  await expect(
    card('Listarr').getByRole('link', { name: /Cloudflare DNS/ })
  ).toBeVisible()
  await card('Listarr').screenshot({ path: info.outputPath('tunnel.png') })
  await expect(tunnel('Hosted elsewhere')).toHaveCount(0)
  await expect(missing('Hosted elsewhere')).toHaveCount(0)
  // The test server has no link for Herman.
  await expect(missing('Balm')).toBeVisible()

  // Editing the project doesn't save the host's link onto it.
  await page.getByRole('button', { name: 'Edit Listarr', exact: true }).click()
  const editor = page.getByRole('dialog')
  const field = editor.getByLabel('Cloudflare tunnel URL')
  await expect(field).toHaveValue('')
  await expect(field).toHaveAttribute(
    'placeholder',
    'Leave blank to use the Forge tunnel'
  )
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor).not.toBeVisible()
  await withDatabase(async (sql) => {
    expect(
      await sql`SELECT tunnel_url FROM project WHERE name = 'Listarr'`
    ).toEqual([{ tunnel_url: null }])
  })
  await expect(tunnel('Listarr')).toHaveAttribute('href', hostLink)

  // A link saved on the project replaces the host's.
  await page.getByRole('button', { name: 'Edit Listarr', exact: true }).click()
  const own = 'https://dash.cloudflare.com/example/tunnels/own'
  await field.fill(own)
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(tunnel('Listarr')).toHaveAttribute('href', own)

  await view(page, 'Missing links').click()
  await expect(card('Balm')).toBeVisible()
  await expect(card('Listarr')).toHaveCount(0)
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
  await page.getByRole('button', { name: 'Download JSON' }).click()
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
      'Couldn’t save this project. Try again.'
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

    // Retrying an initial read must not import anything.
    await takeOffline()
    await page.reload()
    await expect(page.getByRole('alert')).toHaveText(
      'Couldn’t load your projects. Try again.'
    )
    await expect(
      page.getByRole('button', { name: 'Add project', exact: true })
    ).toBeDisabled()
    await page.screenshot({ path: info.outputPath('load-failed.png') })
    await restore()
    await expect(updateProjects(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(counted(page)).toHaveText('1 project')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(
      page.getByRole('heading', {
        name: 'Resilient project, edited',
        exact: true
      })
    ).toBeVisible()

    // A failed update leaves saved projects visible. Retry with the same button.
    await takeOffline()
    await updateProjects(page).click()
    await expect(page.getByRole('alert')).toHaveText(
      'Couldn’t update projects. Try again.'
    )
    await expect(counted(page)).toHaveText('1 project')
    await restore()
    await updateProjects(page).click()
    await expect(counted(page)).toHaveText('29 projects')
    await expect(page.getByRole('alert')).toHaveCount(0)
  })
})
