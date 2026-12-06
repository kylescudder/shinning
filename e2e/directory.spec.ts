import { test, expect } from '@playwright/test'

test('find projects by hostname and follow their management links', async ({
  page
}, info) => {
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true })
  ).toBeVisible()
  await page
    .getByRole('searchbox', { name: 'Search directory' })
    .fill('auth.getbalm.app')
  await expect(page.getByRole('status')).toHaveText('1 project')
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
    balm.getByRole('link', { name: 'Open Cloudflare' })
  ).toHaveAttribute('href', 'https://dash.cloudflare.com/')
  await expect(balm.getByText('Direct tunnel link needed')).toBeVisible()
  await page.screenshot({
    path: info.outputPath('hostname-search.png'),
    fullPage: true
  })
})

test('filter hostnames, recover from no matches and review missing details', async ({
  page
}, info) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'All hostnames' }).click()
  await page
    .getByLabel('Category', { exact: true })
    .selectOption('infrastructure')
  await expect(page.getByRole('status')).toHaveText('2 hostnames')
  await page.getByRole('searchbox').fill('not-a-known-site')
  await expect(page.getByRole('heading', { name: 'No matches' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('0 hostnames')
  await page.getByRole('button', { name: 'Reset filters' }).click()
  await expect(page.getByRole('status')).toHaveText('16 hostnames')
  await page.getByRole('button', { name: 'Needs attention' }).click()
  await page.getByRole('searchbox').fill('sticky')
  await expect(page.getByText('Repository not recorded')).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('1 project')
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    )
    .toBe(true)
  await page.screenshot({
    path: info.outputPath('missing-details.png'),
    fullPage: true
  })
})

test('download the inventory and browse the full directory', async ({
  page
}, info) => {
  await page.goto('/')
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download inventory' }).click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toBe('sitebook-inventory.json')
  const stream = await download.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  const inventory = JSON.parse(Buffer.concat(chunks).toString())
  expect(inventory).toHaveLength(6)
  expect(inventory[0].domains[0].hostname).toBe('getbalm.app')
  await expect(page.getByRole('status')).toHaveText('6 projects')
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
