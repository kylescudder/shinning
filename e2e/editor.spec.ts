import {
  test,
  expect,
  accounts,
  createProject,
  ownerProjects,
  withDatabase
} from './fixtures'

test('create, validate, edit and delete a project with persisted domains and helpful links', async ({
  page
}, info) => {
  const name = `Browser project ${info.project.name}`
  await page.goto('/')
  await page.getByRole('button', { name: 'Add project', exact: true }).click()
  const editor = page.getByRole('dialog')
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor.getByRole('alert')).toHaveText('Enter a project name.')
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
  await editor.getByRole('button', { name: 'Add link' }).click()
  await editor.getByLabel('Link label 1', { exact: true }).fill('Service logs')
  await editor
    .getByLabel('Link URL 1', { exact: true })
    .fill('https://logs.example.test')
  await editor.getByRole('heading').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('project-editor.png') })
  await editor.getByRole('button', { name: 'Save project' }).click()
  await expect(editor).not.toBeVisible()
  await expect(page.getByText('Project added.')).toBeVisible()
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
    card.getByRole('link', { name: 'browser.example.test', exact: true })
  ).toHaveCount(0)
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
  await expect(
    page.getByRole('heading', { name: 'No projects yet' })
  ).toBeVisible()
  await page.screenshot({
    path: info.outputPath('deleted-project.png'),
    fullPage: true
  })
  await withDatabase(async (sql) => {
    expect(await ownerProjects(sql, accounts.owner.email)).toEqual([])
    expect(
      await sql`SELECT hostname FROM domain WHERE hostname IN ('browser.example.test', 'updated.example.test')`
    ).toEqual([])
  })
})

test('unsafe links and malformed or repeated hostnames are explained and nothing is saved', async ({
  page
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Add project', exact: true }).click()
  const editor = page.getByRole('dialog')
  const save = editor.getByRole('button', { name: 'Save project' })
  const alert = editor.getByRole('alert')
  await editor.getByLabel('Project name', { exact: true }).fill('Invalid links')

  const repository = editor.getByLabel('GitHub repository URL')
  await repository.fill('https://user:secret@github.com/example/repo')
  await save.click()
  await expect(alert).toHaveText(
    'Enter a full HTTP or HTTPS URL without a username or password.'
  )
  await repository.fill('javascript:alert(1)')
  await save.click()
  await expect(alert).toHaveText(
    'Enter a full HTTP or HTTPS URL without a username or password.'
  )
  await repository.fill('')

  await editor.getByRole('button', { name: 'Add hostname' }).click()
  await editor.getByRole('button', { name: 'Add hostname' }).click()
  await editor.getByLabel('Hostname 1', { exact: true }).fill('localhost')
  await save.click()
  await expect(alert).toContainText('Enter a hostname such as app.example.com')
  await editor
    .getByLabel('Hostname 1', { exact: true })
    .fill('App.Example.test')
  await editor
    .getByLabel('Hostname 2', { exact: true })
    .fill('app.example.test')
  await save.click()
  await expect(alert).toHaveText(
    'Remove the duplicate hostname from this project.'
  )
  await page.screenshot({
    path: test.info().outputPath('duplicate-hostname.png')
  })
  await editor.getByRole('button', { name: 'Remove hostname 2' }).click()

  await editor.getByRole('button', { name: 'Add link' }).click()
  await editor.getByLabel('Link label 1', { exact: true }).fill('Logs')
  await save.click()
  await expect(alert).toHaveText('Enter a URL for this link.')

  // Nothing reached the inventory; Cancel discards the draft.
  await editor.getByRole('button', { name: 'Cancel' }).click()
  await expect(editor).not.toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'No projects yet' })
  ).toBeVisible()
  await withDatabase(async (sql) => {
    expect(await ownerProjects(sql, accounts.owner.email)).toEqual([])
  })
})

test('a save or delete from a stale tab is refused and the newer edit is kept', async ({
  page
}, info) => {
  await page.goto('/')
  await createProject(page, { name: 'Shared project' })
  const other = await page.context().newPage()
  for (const tab of [page, other]) {
    await tab.goto('/')
    await tab
      .getByRole('button', { name: 'Edit Shared project', exact: true })
      .click()
  }
  const first = page.getByRole('dialog')
  await first
    .getByLabel('Project name', { exact: true })
    .fill('Saved in the first tab')
  await first.getByRole('button', { name: 'Save project' }).click()
  await expect(first).not.toBeVisible()

  const stale = other.getByRole('dialog')
  await stale
    .getByLabel('Project name', { exact: true })
    .fill('Saved in the stale tab')
  await stale.getByRole('button', { name: 'Save project' }).click()
  await expect(stale.getByRole('alert')).toHaveText(
    'This project changed or was removed. Reload before saving again.'
  )
  await expect(stale).toBeVisible()
  await other.screenshot({ path: info.outputPath('stale-save.png') })

  await stale
    .getByRole('button', { name: 'Delete project', exact: true })
    .click()
  await stale.getByRole('button', { name: 'Confirm deletion' }).click()
  await expect(stale.getByRole('alert')).toHaveText(
    'This project changed or was removed. Reload before trying again.'
  )

  await other.reload()
  await expect(
    other.getByRole('heading', { name: 'Saved in the first tab', exact: true })
  ).toBeVisible()
  await withDatabase(async (sql) => {
    expect(
      (await ownerProjects(sql, accounts.owner.email)).map(
        ({ name, version }) => ({ name, version })
      )
    ).toEqual([{ name: 'Saved in the first tab', version: 2 }])
  })
})

test('keyboard: slash focuses search, Escape closes the editor unsaved, Enter saves', async ({
  page
}, info) => {
  await page.goto('/')
  await createProject(page, { name: 'Keyboard project' })
  await page.reload()
  await expect(page.getByRole('status').first()).toHaveText('1 project')

  await page.keyboard.press('/')
  const search = page.getByRole('searchbox', { name: 'Search directory' })
  await expect(search).toBeFocused()
  // Typing a slash into the search box types it, rather than refocusing.
  await page.keyboard.type('a/b')
  await expect(search).toHaveValue('a/b')
  await search.fill('')

  await page
    .getByRole('button', { name: 'Edit Keyboard project', exact: true })
    .click()
  const editor = page.getByRole('dialog')
  const name = editor.getByLabel('Project name', { exact: true })
  // The editor opens ready to type the name.
  await expect(name).toBeFocused()
  await page.screenshot({ path: info.outputPath('editor-opened.png') })
  await name.fill('Changed then abandoned')
  await page.keyboard.press('Escape')
  await expect(editor).not.toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Keyboard project', exact: true })
  ).toBeVisible()

  await page.getByRole('button', { name: 'Add project', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(editor).toBeVisible()
  await expect(name).toBeFocused()
  await page.keyboard.type('Typed and saved')
  await page.keyboard.press('Enter')
  await expect(editor).not.toBeVisible()
  await page.reload()
  await expect(
    page.getByRole('heading', { name: 'Typed and saved', exact: true })
  ).toBeVisible()
})
