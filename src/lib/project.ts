import { z } from 'zod'
const optionalUrl = z
  .string()
  .trim()
  .max(2048)
  .transform((s) => s || null)
  .nullable()
  .refine(
    (v) =>
      !v ||
      (URL.canParse(v) &&
        ['https:', 'http:'].includes(new URL(v).protocol) &&
        !new URL(v).username &&
        !new URL(v).password),
    'Use a full http or https URL without credentials.'
  )
const hostname = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .regex(
    /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
    'Enter a hostname such as app.example.com, without https or a path.'
  )
export const projectInput = z
  .strictObject({
    name: z.string().trim().min(1, 'Name is required.').max(120),
    description: z.string().trim().max(500),
    category: z.enum(['app', 'website', 'infrastructure']),
    repository: optionalUrl,
    tunnelUrl: optionalUrl,
    hosting: z.string().trim().max(120),
    notes: z.string().trim().max(5000),
    resources: z
      .array(
        z.strictObject({
          label: z.string().trim().min(1).max(80),
          url: optionalUrl.refine((v) => !!v, 'URL is required.')
        })
      )
      .max(30),
    domains: z
      .array(
        z.strictObject({ hostname, purpose: z.string().trim().min(1).max(80) })
      )
      .max(100)
  })
  .refine(
    (v) => new Set(v.domains.map((d) => d.hostname)).size === v.domains.length,
    {
      message: 'Each hostname must be unique within a project.',
      path: ['domains']
    }
  )
export type ProjectInput = z.input<typeof projectInput>
export type Project = Omit<z.output<typeof projectInput>, 'resources'> & {
  resources: { label: string; url: string }[]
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
