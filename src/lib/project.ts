import { z } from 'zod'
const optionalUrl = z
  .string()
  .trim()
  .max(2048, 'Use no more than 2,048 characters for a URL.')
  .transform((s) => s || null)
  .nullable()
  .refine(
    (v) =>
      !v ||
      (URL.canParse(v) &&
        ['https:', 'http:'].includes(new URL(v).protocol) &&
        !new URL(v).username &&
        !new URL(v).password),
    'Enter a full HTTP or HTTPS URL without a username or password.'
  )
const hostname = z
  .string()
  .trim()
  .toLowerCase()
  .max(253, 'Use no more than 253 characters for a hostname.')
  .regex(
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
    'Enter a hostname such as app.example.com. Leave out https:// and anything after the hostname.'
  )
export const projectInput = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(1, 'Enter a project name.')
      .max(120, 'Use no more than 120 characters for the project name.'),
    description: z
      .string()
      .trim()
      .max(500, 'Use no more than 500 characters for the description.'),
    category: z.enum(['app', 'website', 'infrastructure']),
    repository: optionalUrl,
    tunnelUrl: optionalUrl,
    hosting: z
      .string()
      .trim()
      .max(120, 'Use no more than 120 characters for the host.'),
    notes: z
      .string()
      .trim()
      .max(5000, 'Use no more than 5,000 characters for notes.'),
    resources: z
      .array(
        z.strictObject({
          label: z
            .string()
            .trim()
            .min(1, 'Enter a label for this link.')
            .max(80, 'Use no more than 80 characters for the link label.'),
          url: optionalUrl.refine((v) => !!v, 'Enter a URL for this link.')
        })
      )
      .max(30, 'You can add up to 30 other links per project.'),
    domains: z
      .array(
        z.strictObject({
          hostname,
          purpose: z
            .string()
            .trim()
            .min(1, 'Describe what this hostname is used for.')
            .max(
              80,
              'Use no more than 80 characters for the hostname’s purpose.'
            )
        })
      )
      .max(100, 'You can add up to 100 hostnames per project.')
  })
  .refine(
    (v) => new Set(v.domains.map((d) => d.hostname)).size === v.domains.length,
    {
      message: 'Remove the duplicate hostname from this project.',
      path: ['domains']
    }
  )
export type ProjectInput = z.input<typeof projectInput>
export type Project = Omit<z.output<typeof projectInput>, 'resources'> & {
  resources: { label: string; url: string }[]
  /** The tunnel its host uses, from CLOUDFLARE_TUNNEL_URLS. Never saved. */
  hostTunnelUrl: string | null
  id: string
  version: number
  updatedAt: string
}

export function githubRepository(value: string | null) {
  if (!value || !URL.canParse(value)) return null
  const url = new URL(value)
  if (
    !['https://github.com', 'http://github.com'].includes(url.origin) ||
    url.username ||
    url.password
  )
    return null
  const path = url.pathname.replace(/\/$/, '').replace(/\.git$/i, '')
  const parts = /^\/([\w-]+)\/([\w.-]+)$/.exec(path)
  if (!parts || ['.', '..'].includes(parts[2])) return null
  return path.slice(1)
}
