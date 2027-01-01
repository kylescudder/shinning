import { expect, test } from 'bun:test'
import starter from '../src/data/projects.json'
import { cloudflareDnsLinks } from '../src/lib/cloudflare'

test('a project links to the DNS records of each Cloudflare domain it uses, once', () => {
  expect(
    cloudflareDnsLinks([
      'deploy-wedding-photos.kylescudder.co.uk',
      'photos.thescudders.org',
      'www.photos.thescudders.org'
    ])
  ).toEqual([
    {
      zone: 'kylescudder.co.uk',
      url: 'https://dash.cloudflare.com/?to=/:account/kylescudder.co.uk/dns/records'
    },
    {
      zone: 'thescudders.org',
      url: 'https://dash.cloudflare.com/?to=/:account/thescudders.org/dns/records'
    }
  ])
  expect(cloudflareDnsLinks(['getbalm.app']).map(({ zone }) => zone)).toEqual([
    'getbalm.app'
  ])
})

test('hostnames outside the Cloudflare account get no DNS link', () => {
  expect(
    cloudflareDnsLinks(['app.example.com', 'notgetbalm.app', 'co.uk'])
  ).toEqual([])
})

test('every hostname in the saved list belongs to a known Cloudflare domain', () => {
  for (const { domains } of starter)
    for (const { hostname } of domains)
      expect(cloudflareDnsLinks([hostname]), hostname).toHaveLength(1)
})
