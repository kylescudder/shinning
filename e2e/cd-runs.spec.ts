import { test, expect, createProject } from './fixtures'

test('compare the latest CD run with production and inspect earlier failures', async ({
  page
}, info) => {
  await page.goto('/')
  await createProject(page, {
    name: 'Garden',
    description: 'A directory of community gardens.',
    repository: 'https://github.com/example/garden',
    domains: [{ hostname: 'garden.example.test', purpose: 'Website' }]
  })
  await page.reload()
  const panel = page.getByRole('group', { name: 'CD runs' })
  await panel.getByText('CD runs', { exact: true }).click()
  await expect(panel.getByText('2 failed')).toBeVisible()
  await expect(panel.getByText(/1 newer run/)).toBeVisible()
  const rows = panel.getByRole('listitem')
  await expect(rows).toHaveCount(4)
  await expect(rows.first()).toContainText('Latest')
  await expect(rows.first()).toContainText('Failed')
  await expect(rows.first().getByRole('link', { name: /#24/ })).toHaveAttribute(
    'href',
    'https://github.com/example/garden/actions/runs/104'
  )
  await expect(rows.nth(1)).toContainText('production')
  await expect(rows.nth(1)).toContainText('efa3b9c')
  await expect(rows.nth(2)).toContainText('Failed')
  await expect(rows.nth(3)).toContainText('Cancelled')
  await expect(panel.getByText('CI', { exact: true })).toHaveCount(0)
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth
    )
  ).toBe(true)
  await panel.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: info.outputPath('history.png') })
  const refresh = page.waitForResponse((r) => r.url().endsWith('/cd-runs'))
  await panel.getByRole('button', { name: 'Refresh' }).click()
  expect((await refresh).status()).toBe(200)
})

test('missing workflows and GitHub access errors stay with their own project', async ({
  page
}, info) => {
  await page.goto('/')
  await createProject(page, {
    name: 'Archive',
    repository: 'https://github.com/example/empty'
  })
  await createProject(page, {
    name: 'Orchard',
    repository: 'https://github.com/example/private'
  })
  await createProject(page, { name: 'No repository' })
  await page.reload()
  await expect(page.getByRole('group', { name: 'CD runs' })).toHaveCount(2)
  const archive = page.getByRole('article').filter({ hasText: 'Archive' })
  await archive.scrollIntoViewIfNeeded()
  await expect(archive.getByText('No runs found')).toBeVisible()
  await archive.getByText('CD runs', { exact: true }).click()
  await expect(
    archive.getByText('No CD, deploy or release workflows found.')
  ).toBeVisible()
  const orchard = page.getByRole('article').filter({ hasText: 'Orchard' })
  await orchard.scrollIntoViewIfNeeded()
  await expect(orchard.getByText('Status unavailable')).toBeVisible()
  await orchard.getByText('CD runs', { exact: true }).click()
  await expect(orchard.getByRole('alert')).toContainText(
    'GitHub Actions is unavailable'
  )
  await expect(
    orchard.getByRole('link', { name: /GitHub Actions/ })
  ).toHaveAttribute('href', 'https://github.com/example/private/actions')
  await expect(page.getByText('private provider error')).toHaveCount(0)
  await orchard.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: info.outputPath('unavailable.png') })
})

test('the latest CD run is marked as deployed only when GitHub confirms it', async ({
  page
}, info) => {
  await page.goto('/')
  await createProject(page, {
    name: 'Garden',
    repository: 'https://github.com/example/current'
  })
  await page.reload()
  const panel = page.getByRole('group', { name: 'CD runs' })
  await panel.getByText('CD runs', { exact: true }).click()
  await expect(panel.getByText(/Matches latest run/)).toBeVisible()
  const latest = panel.getByRole('listitem').first()
  await expect(latest).toContainText('Passed')
  await expect(latest).toContainText('production')
  await panel.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: info.outputPath('current.png') })
})

test('project cards show the latest run before expanding and keep the refreshed result after closing', async ({
  page
}, info) => {
  await page.goto('/')
  await createProject(page, {
    name: 'Garden',
    repository: 'https://github.com/example/garden',
    description: 'A directory of community gardens.',
    domains: [{ hostname: 'garden.example.test', purpose: 'Website' }]
  })
  await createProject(page, {
    name: 'Orchard',
    repository: 'https://github.com/example/current'
  })
  const historyRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/cd-runs')) historyRequests.push(request.url())
  })
  await page.reload()
  const garden = page.getByRole('article').filter({ hasText: 'Garden' })
  const summary = garden.locator('summary')
  // Cards ask GitHub only once they are near the screen.
  await garden.scrollIntoViewIfNeeded()
  await expect(summary).toContainText('Release #24')
  await expect(summary.getByText('Failed')).toBeVisible()
  const label = await summary.getByText('CD runs').boundingBox()
  const badge = await summary.getByText('Failed').boundingBox()
  expect(badge!.y).toBeLessThan(label!.y + label!.height)
  await expect(garden.getByRole('listitem')).toHaveCount(0)
  await garden.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  await page.screenshot({ path: info.outputPath('collapsed.png') })
  const orchard = page.getByRole('article').filter({ hasText: 'Orchard' })
  await orchard.scrollIntoViewIfNeeded()
  await expect(orchard.locator('summary').getByText('Passed')).toBeVisible()
  expect(historyRequests).toHaveLength(0)
  await summary.click()
  await expect(garden.getByText(/1 newer run/)).toBeVisible()
  await summary.click()
  await expect(summary.getByText('Failed')).toBeVisible()
  expect(historyRequests).toHaveLength(1)

  // Update projects checks the cards already on screen again.
  const { pathname } = new URL(historyRequests[0])
  const rechecked = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname === pathname && url.searchParams.get('latest') === '1'
  })
  await page.getByRole('button', { name: 'Update projects' }).click()
  expect((await rechecked).status()).toBe(200)
})
