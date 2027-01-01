// Domains managed in the Cloudflare account. Add new ones here: a hostname on
// any other domain gets no DNS link, because Cloudflare has no page for it.
const zones = [
  'deadwaxclub.app',
  'diald.club',
  'getbalm.app',
  'growmoss.app',
  'jaiscudderplumbing.co.uk',
  'kylescudder.co.uk',
  'thedatepot.co.uk',
  'thescudders.org'
]

// Cloudflare fills in `:account` for whoever is signed in, so no account ID is
// stored here.
export function cloudflareDnsLinks(hostnames: string[]) {
  return zones
    .filter((zone) =>
      hostnames.some((host) => host === zone || host.endsWith(`.${zone}`))
    )
    .map((zone) => ({
      zone,
      url: `https://dash.cloudflare.com/?to=/:account/${zone}/dns/records`
    }))
}
