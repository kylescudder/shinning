import { expect, test } from 'bun:test'
import { projectInput } from '../src/lib/project'

const valid = {
  name: '  Shinning  ',
  description: '',
  category: 'app',
  repository: 'https://github.com/example/shinning',
  tunnelUrl: '',
  hosting: 'Herman',
  notes: '',
  resources: [{ label: 'Logs', url: 'https://logs.example.test' }],
  domains: [{ hostname: ' App.Example.TEST ', purpose: 'Website' }]
}
const issue = (input: unknown) => {
  const result = projectInput.safeParse(input)
  return result.success ? undefined : result.error.issues[0].message
}

test('valid input is trimmed, hostnames are lowercased and empty links become null', () => {
  const parsed = projectInput.parse(valid)
  expect(parsed.name).toBe('Shinning')
  expect(parsed.tunnelUrl).toBeNull()
  expect(parsed.repository).toBe('https://github.com/example/shinning')
  expect(parsed.domains).toEqual([
    { hostname: 'app.example.test', purpose: 'Website' }
  ])
})

test('a name is required and categories are limited', () => {
  expect(issue({ ...valid, name: '   ' })).toBe('Enter a project name.')
  expect(issue({ ...valid, name: 'x'.repeat(121) })).toBeDefined()
  expect(issue({ ...valid, category: 'database' })).toBeDefined()
})

test('links must be plain http or https URLs without credentials', () => {
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,hi',
    'ftp://files.example.test',
    'https://user:secret@example.test',
    'https://:secret@example.test',
    'github.com/example/repo',
    'https://' + 'a'.repeat(2048)
  ]) {
    expect(issue({ ...valid, repository: url }), url).toBeDefined()
    expect(issue({ ...valid, tunnelUrl: url }), url).toBeDefined()
    expect(
      issue({ ...valid, resources: [{ label: 'Link', url }] }),
      url
    ).toBeDefined()
  }
  expect(issue({ ...valid, repository: 'http://intranet.example.test' })).toBe(
    undefined
  )
  // A labelled link needs a URL; a URL needs a label.
  expect(issue({ ...valid, resources: [{ label: 'Logs', url: '' }] })).toBe(
    'Enter a URL for this link.'
  )
  expect(
    issue({
      ...valid,
      resources: [{ label: ' ', url: 'https://example.test' }]
    })
  ).toBeDefined()
})

test('hostnames are bare, well-formed and unique within a project', () => {
  for (const hostname of [
    'https://app.example.test',
    'app.example.test/path',
    'localhost',
    '-app.example.test',
    'app-.example.test',
    'app_1.example.test',
    'app..example.test',
    'app.example.123',
    '192.168.1.1',
    'a'.repeat(64) + '.example.test'
  ])
    expect(
      issue({ ...valid, domains: [{ hostname, purpose: 'Website' }] }),
      hostname
    ).toBe(
      'Enter a hostname such as app.example.com. Leave out https:// and anything after the hostname.'
    )
  expect(
    issue({
      ...valid,
      domains: [
        { hostname: ('a'.repeat(60) + '.').repeat(5) + 'test', purpose: 'x' }
      ]
    })
  ).toBeDefined()
  expect(
    issue({
      ...valid,
      domains: [{ hostname: 'xn--bcher-kva.example', purpose: 'Website' }]
    })
  ).toBeUndefined()
  expect(
    issue({
      ...valid,
      domains: [
        { hostname: 'APP.example.test', purpose: 'Website' },
        { hostname: 'app.example.test', purpose: 'Admin' }
      ]
    })
  ).toBe('Remove the duplicate hostname from this project.')
  expect(
    issue({
      ...valid,
      domains: [{ hostname: 'app.example.test', purpose: '' }]
    })
  ).toBeDefined()
})

test('unknown fields are refused and list sizes are bounded', () => {
  for (const extra of [
    { ownerId: 'someone-else' },
    { id: 'chosen' },
    { version: 3 },
    { updatedAt: '2026-01-01' }
  ])
    expect(issue({ ...valid, ...extra }), Object.keys(extra)[0]).toBeDefined()
  expect(
    issue({
      ...valid,
      domains: [{ hostname: 'a.example.test', purpose: 'x', extra: 1 }]
    })
  ).toBeDefined()
  const link = { label: 'Link', url: 'https://example.test' }
  expect(issue({ ...valid, resources: Array(30).fill(link) })).toBeUndefined()
  expect(issue({ ...valid, resources: Array(31).fill(link) })).toBeDefined()
  const domains = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      hostname: `host-${i}.example.test`,
      purpose: 'Website'
    }))
  expect(issue({ ...valid, domains: domains(100) })).toBeUndefined()
  expect(issue({ ...valid, domains: domains(101) })).toBeDefined()
})
