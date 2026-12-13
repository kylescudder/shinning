import { test, expect } from '@playwright/test'

test('a signed-in visitor at an unknown address sees the not-found page and returns to projects', async ({
  page
}, info) => {
  const response = await page.goto('/no-such-page')
  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: "This page doesn't exist" })
  ).toBeVisible()
  await page.screenshot({
    path: info.outputPath('not-found.png'),
    fullPage: true
  })
  await page.getByRole('link', { name: 'Back to your projects' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(
    page.getByRole('heading', { name: 'Projects', exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Add project', exact: true })
  ).toBeEnabled()
})
