import type { Project } from './project'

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

// Hosts that serve every project through one shared Cloudflare tunnel. Projects
// hosted anywhere else aren't expected to have a tunnel link.
const tunnelHosts = ['herman', 'forge']

type TunnelFields = Pick<Project, 'tunnelUrl' | 'hostTunnelUrl' | 'hosting'>

/** The project's own saved link, or else the link for its host's tunnel. */
export const tunnelLink = (p: TunnelFields) => p.tunnelUrl || p.hostTunnelUrl

export const missingTunnelLink = (p: TunnelFields) =>
  !tunnelLink(p) && tunnelHosts.includes(p.hosting.toLowerCase())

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
