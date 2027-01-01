import { randomUUID } from 'node:crypto'
import { and, eq, inArray, asc } from 'drizzle-orm'
import { z } from 'zod'
import type { db } from './db'
import { projects, domains } from './schema'
import { isVerifiedAdmin } from './auth-policy'
import {
  GitHubError,
  loadCdRuns,
  loadLatestCdRun,
  type GitHubOptions
} from './cd-runs'
import { githubRepository, projectInput } from '../lib/project'
import starter from '../data/projects.json'
type Identity = { id: string; email: string; emailVerified: boolean }
type Settings = {
  github?: GitHubOptions
  /** Cloudflare tunnel links by lowercase host name. */
  tunnelUrls?: ReadonlyMap<string, string>
  origin: string
  allowedEmails: readonly string[]
  getSession: (headers: Headers) => Promise<{ user: Identity } | null>
}
class RequestError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}
async function body(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) throw new RequestError(400, 'Request body is required.')
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 100_000) {
        await reader.cancel()
        throw new RequestError(413, 'This project is too large.')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString()) as unknown
  } catch {
    throw new RequestError(400, 'Enter valid project data.')
  }
}
export function createProjectHandler(database: typeof db, settings: Settings) {
  const json = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    })
  return async (request: Request) => {
    try {
      const session = await settings.getSession(request.headers)
      if (!session)
        return json({ error: 'Sign in to view your projects.' }, 401)
      if (!isVerifiedAdmin(session.user, settings.allowedEmails))
        return json({ error: 'This account does not have access.' }, 403)
      if (
        request.method !== 'GET' &&
        (request.headers.get('origin') !== settings.origin ||
          request.headers.get('sec-fetch-site') === 'cross-site')
      )
        return json({ error: 'Cross-site request refused.' }, 403)
      const owner = eq(projects.ownerId, session.user.id)
      const url = new URL(request.url)
      const tail = url.pathname.slice('/api/projects'.length).replace(/^\//, '')
      if (request.method === 'GET' && !tail) {
        const rows = await database
          .select()
          .from(projects)
          .where(owner)
          .orderBy(asc(projects.name))
        const domainRows = rows.length
          ? await database
              .select()
              .from(domains)
              .where(
                inArray(
                  domains.projectId,
                  rows.map((p) => p.id)
                )
              )
              .orderBy(asc(domains.hostname))
          : []
        return json(
          rows.map(({ ownerId: _owner, ...p }) => ({
            ...p,
            hostTunnelUrl:
              settings.tunnelUrls?.get(p.hosting.toLowerCase()) ?? null,
            domains: domainRows
              .filter((d) => d.projectId === p.id)
              .map(({ hostname, purpose }) => ({ hostname, purpose }))
          }))
        )
      }
      const history = /^([^/]+)\/cd-runs$/.exec(tail)
      if (request.method === 'GET' && history) {
        const [project] = await database
          .select({ repository: projects.repository })
          .from(projects)
          .where(and(owner, eq(projects.id, history[1])))
        if (!project) return json({ error: 'Project not found.' }, 404)
        const repo = githubRepository(project.repository)
        if (!repo)
          return json(
            { error: 'Add a GitHub repository to view CD runs.' },
            400
          )
        try {
          const load =
            url.searchParams.get('latest') === '1'
              ? loadLatestCdRun
              : loadCdRuns
          return json(await load(repo, settings.github))
        } catch (error) {
          return json(
            {
              error:
                error instanceof GitHubError
                  ? error.message
                  : 'Couldn’t load CD runs from GitHub. Try again.'
            },
            502
          )
        }
      }
      if (request.method === 'POST' && tail === 'import') {
        // New starter projects are added. Starter projects still at version 1
        // (never edited) are refreshed to the current starter data; edited
        // projects are left alone.
        const counts = await database.transaction(async (tx) => {
          let added = 0,
            refreshed = 0
          for (const item of starter) {
            const { id: _starterId, ...entry } = item
            const parsed = projectInput.parse({ ...entry, resources: [] })
            const id = `${session.user.id}-starter-${item.id}`
            const { domains: items, ...values } = parsed
            const [created] = await tx
              .insert(projects)
              .values({
                ...values,
                resources: [],
                id,
                ownerId: session.user.id
              })
              .onConflictDoNothing()
              .returning({ id: projects.id })
            if (created) added++
            else {
              const [untouched] = await tx
                .update(projects)
                .set({ ...values, resources: [], updatedAt: new Date() })
                .where(and(owner, eq(projects.id, id), eq(projects.version, 1)))
                .returning({ id: projects.id })
              if (!untouched) continue
              refreshed++
              await tx.delete(domains).where(eq(domains.projectId, id))
            }
            if (items.length)
              await tx
                .insert(domains)
                .values(
                  items.map((d) => ({ ...d, id: randomUUID(), projectId: id }))
                )
          }
          return { added, refreshed }
        })
        return json({ success: true, ...counts })
      }
      if (request.method === 'POST' && !tail) {
        const parsed = projectInput.safeParse(await body(request))
        if (!parsed.success)
          return json({ error: parsed.error.issues[0].message }, 400)
        const { domains: items, resources, ...values } = parsed.data
        const id = randomUUID()
        await database.transaction(async (tx) => {
          await tx.insert(projects).values({
            ...values,
            resources: resources.map((r) => ({ ...r, url: r.url! })),
            id,
            ownerId: session.user.id
          })
          if (items.length)
            await tx
              .insert(domains)
              .values(
                items.map((d) => ({ ...d, id: randomUUID(), projectId: id }))
              )
        })
        return json({ id }, 201)
      }
      if (tail && ['PUT', 'DELETE'].includes(request.method)) {
        const raw = await body(request)
        const envelope = z
          .object({ version: z.number().int().positive() })
          .safeParse(raw)
        if (!envelope.success)
          return json(
            { error: 'A project version is required. Reload and try again.' },
            400
          )
        const match = and(
          owner,
          eq(projects.id, tail),
          eq(projects.version, envelope.data.version)
        )
        if (request.method === 'DELETE') {
          const deleted = await database
            .delete(projects)
            .where(match)
            .returning({ id: projects.id })
          if (!deleted.length)
            return json(
              {
                error:
                  'This project changed or was removed. Reload before trying again.'
              },
              409
            )
          return json({ success: true })
        }
        const { version: _v, ...input } = raw as Record<string, unknown>
        const parsed = projectInput.safeParse(input)
        if (!parsed.success)
          return json({ error: parsed.error.issues[0].message }, 400)
        const { domains: items, resources, ...values } = parsed.data
        await database.transaction(async (tx) => {
          const updated = await tx
            .update(projects)
            .set({
              ...values,
              resources: resources.map((r) => ({ ...r, url: r.url! })),
              version: envelope.data.version + 1,
              updatedAt: new Date()
            })
            .where(match)
            .returning({ id: projects.id })
          if (!updated.length)
            throw new RequestError(
              409,
              'This project changed or was removed. Reload before saving again.'
            )
          await tx.delete(domains).where(eq(domains.projectId, tail))
          if (items.length)
            await tx
              .insert(domains)
              .values(
                items.map((d) => ({ ...d, id: randomUUID(), projectId: tail }))
              )
        })
        return json({ success: true })
      }
      return json({ error: 'Not found' }, 404)
    } catch (error) {
      if (error instanceof RequestError)
        return json({ error: error.message }, error.status)
      return json(
        {
          error:
            request.method === 'GET'
              ? 'Couldn’t load your projects. Try again.'
              : request.method === 'DELETE'
                ? 'Couldn’t delete this project. Try again.'
                : new URL(request.url).pathname === '/api/projects/import'
                  ? 'Couldn’t update projects. Try again.'
                  : 'Couldn’t save this project. Try again.'
        },
        500
      )
    }
  }
}
