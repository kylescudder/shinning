import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useRef,
  type FormEvent
} from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { projectInput, type Project, type ProjectInput } from '@/lib/project'
const UserMenu = lazy(() =>
  import('./BetterAuthUserMenu').then((m) => ({
    default: m.BetterAuthUserMenu
  }))
)
class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}
async function api<T>(
  path = '/api/projects',
  method = 'GET',
  data?: unknown
): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: data ? { 'Content-Type': 'application/json' } : undefined,
    body: data ? JSON.stringify(data) : undefined
  })
  const body = await response.json()
  if (!response.ok)
    throw new ApiError(
      response.status,
      body.error ?? 'Unable to load your projects.'
    )
  return body
}
const blank: ProjectInput = {
  name: '',
  description: '',
  category: 'website',
  repository: '',
  tunnelUrl: '',
  hosting: 'Herman',
  notes: '',
  resources: [],
  domains: []
}
const views = {
  projects: [
    'Projects',
    'Everything you run, and the links that hold it together.'
  ],
  domains: ['All hostnames', 'Every hostname, with its project and purpose.'],
  attention: [
    'Needs attention',
    'Fill in missing repository and direct tunnel links.'
  ]
} as const
type View = keyof typeof views
function external(url: string, label: string, detail?: string) {
  return (
    <a href={url} target='_blank' rel='noopener noreferrer'>
      <span>{label}</span>
      {detail && <small>{detail}</small>}
    </a>
  )
}
export function Directory() {
  const navigate = useNavigate(),
    client = useQueryClient()
  const [view, setView] = useState<View>('projects'),
    [search, setSearch] = useState(''),
    [category, setCategory] = useState('all')
  const [editing, setEditing] = useState<Project | 'new' | null>(null),
    [notice, setNotice] = useState('')
  const query = useQuery({
    queryKey: ['projects'],
    queryFn: () => api<Project[]>(),
    retry: false
  })
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401)
      void navigate({ href: '/auth/sign-in', replace: true })
  }, [query.error, navigate])
  const starter = useMutation({
    mutationFn: () =>
      api<{ added: number; refreshed: number }>(
        '/api/projects/import',
        'POST',
        {}
      ),
    onSuccess: async ({ added, refreshed }) => {
      await client.invalidateQueries({ queryKey: ['projects'] })
      const plural = (n: number) => `${n} ${n === 1 ? 'project' : 'projects'}`
      setNotice(
        added || refreshed
          ? `Starter inventory imported: ${plural(added)} added, ${plural(refreshed)} refreshed.`
          : 'Starter inventory is already up to date. Edited projects were left alone.'
      )
    }
  })
  const projects = query.data ?? []
  const attention = projects.filter((p) => !p.repository || !p.tunnelUrl)
  const matching = projects.filter(
    (p) =>
      (view !== 'attention' || !p.repository || !p.tunnelUrl) &&
      (category === 'all' || category === p.category) &&
      JSON.stringify(p).toLowerCase().includes(search.trim().toLowerCase())
  )
  const hostnames = projects
    .filter((p) => category === 'all' || category === p.category)
    .flatMap((p) => p.domains.map((d) => ({ ...d, project: p.name })))
    .filter((d) =>
      `${d.hostname} ${d.project} ${d.purpose}`
        .toLowerCase()
        .includes(search.trim().toLowerCase())
    )
  const count = view === 'domains' ? hostnames.length : matching.length
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        !(
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement
        )
      ) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  }, [])
  async function exportInventory() {
    try {
      const fresh = await api<Project[]>()
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(fresh, null, 2)], { type: 'application/json' })
      )
      const a = document.createElement('a')
      a.href = url
      a.download = 'shinning-inventory.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Download failed.')
    }
  }
  return (
    <div className='app-shell'>
      <aside className='sidebar'>
        <a className='brand' href='/'>
          <img className='brand-icon' src='/favicon.svg' alt='' />
          Shinning
        </a>
        <p className='sidebar-caption'>Keeping your patch of the web tidy</p>
        <nav aria-label='Directory views'>
          {(Object.keys(views) as View[]).map((v) => (
            <button
              key={v}
              className={`nav-item ${view === v ? 'active' : ''}`}
              aria-pressed={view === v}
              onClick={() => setView(v)}
            >
              <span aria-hidden='true'>
                {v === 'projects' ? '▦' : v === 'domains' ? '◎' : '◇'}
              </span>
              {views[v][0]}
              <span className='count'>
                {v === 'projects'
                  ? projects.length
                  : v === 'domains'
                    ? projects.reduce((n, p) => n + p.domains.length, 0)
                    : attention.length}
              </span>
            </button>
          ))}
        </nav>
        <div className='shortcuts'>
          <h2>Quick access</h2>
          {external('https://dash.cloudflare.com/', 'Cloudflare dashboard')}
          {external('https://github.com/kylescudder', 'GitHub repositories')}
          {external(
            'https://github.com/kylescudder/deploy-core',
            'Deployment infrastructure'
          )}
        </div>
        <div className='sidebar-bottom'>
          <span className='small-mark'>S</span>
          <div>
            <strong>Your inventory</strong>
            <span>Saved to your account</span>
          </div>
        </div>
      </aside>
      <main className='directory-main'>
        <header className='topbar'>
          <span>Personal directory</span>
          <div className='header-actions'>
            <button
              className='quiet-button'
              onClick={() => void exportInventory()}
              disabled={!query.data}
            >
              Download inventory
            </button>
            <Suspense fallback={<a href='/profile'>Profile</a>}>
              <UserMenu />
            </Suspense>
          </div>
        </header>
        <section className='intro'>
          <div>
            <h1>{views[view][0]}</h1>
            <p>{views[view][1]}</p>
          </div>
          <button
            className='primary-button'
            onClick={() => setEditing('new')}
            disabled={!query.data}
          >
            Add project
          </button>
        </section>
        <section className='toolbar' aria-label='Search and filter'>
          <label className='search'>
            <span aria-hidden='true'>⌕</span>
            <input
              ref={searchRef}
              type='search'
              placeholder='Find a project, domain or repository…'
              aria-label='Search directory'
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <kbd>/</kbd>
          </label>
          <label className='category-label'>
            Category
            <select
              aria-label='Category'
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value='all'>All categories</option>
              <option value='app'>Apps</option>
              <option value='website'>Websites</option>
              <option value='infrastructure'>Infrastructure</option>
            </select>
          </label>
        </section>
        <div className='results-summary'>
          <p role='status' aria-live='polite'>
            {query.isPending
              ? 'Loading inventory…'
              : `${count} ${view === 'domains' ? (count === 1 ? 'hostname' : 'hostnames') : count === 1 ? 'project' : 'projects'}`}
          </p>
          <span className='results-actions'>
            {projects.length > 0 && (
              <button
                className='text-button'
                disabled={starter.isPending}
                onClick={() => starter.mutate()}
              >
                {starter.isPending ? 'Importing…' : 'Import starter inventory'}
              </button>
            )}
            <button
              className='text-button'
              onClick={() => void query.refetch()}
            >
              Reload inventory
            </button>
          </span>
        </div>
        {projects.length > 0 && starter.error && (
          <p role='alert'>{starter.error.message}</p>
        )}
        {query.error && (
          <div className='error-panel' role='alert'>
            <p>{query.error.message}</p>
            {query.error instanceof ApiError &&
              [401, 403].includes(query.error.status) && (
                <a href='/auth/sign-out'>Sign in with an approved account</a>
              )}
          </div>
        )}
        {notice && (
          <p role='status' className='notice'>
            {notice}
          </p>
        )}
        {!query.isPending && !query.error && projects.length === 0 && (
          <section className='empty'>
            <h2>Give your sites a home.</h2>
            <p>
              Add your first project, or start with every project and hostname
              routed through Herman and Cloudflare.
            </p>
            <button
              className='quiet-button'
              disabled={starter.isPending}
              onClick={() => starter.mutate()}
            >
              {starter.isPending ? 'Importing…' : 'Import starter inventory'}
            </button>
            {starter.error && <p role='alert'>{starter.error.message}</p>}
          </section>
        )}
        {!query.isPending &&
          !query.error &&
          projects.length > 0 &&
          count === 0 && (
            <section className='empty'>
              <h2>No matches</h2>
              <p>
                Try another project name or hostname, or reset your filters.
              </p>
              <button
                className='quiet-button'
                onClick={() => {
                  setSearch('')
                  setCategory('all')
                }}
              >
                Reset filters
              </button>
            </section>
          )}
        {view !== 'domains' ? (
          <section className='project-list' aria-label='Projects'>
            {matching.map((p) => (
              <article className='project' key={p.id}>
                <div className='project-heading'>
                  <span
                    className={`project-icon ${p.category}`}
                    aria-hidden='true'
                  >
                    {p.name.slice(0, 1)}
                  </span>
                  <div>
                    <h2>{p.name}</h2>
                    <p>{p.description}</p>
                  </div>
                  <button
                    className='quiet-button edit-button'
                    onClick={() => setEditing(p)}
                    aria-label={`Edit ${p.name}`}
                  >
                    Edit
                  </button>
                </div>
                <div className='project-body'>
                  <div className='domain-list'>
                    <h3>
                      Hostnames <span>{p.domains.length}</span>
                    </h3>
                    {p.domains.length ? (
                      p.domains.map((d) => (
                        <div className='domain' key={d.hostname}>
                          {external(`https://${d.hostname}`, d.hostname)}
                          <span>{d.purpose}</span>
                        </div>
                      ))
                    ) : (
                      <p className='missing'>No hostnames recorded</p>
                    )}
                  </div>
                  <div className='resources'>
                    <h3>Manage project</h3>
                    {p.repository ? (
                      external(
                        p.repository,
                        'GitHub repository',
                        p.repository.replace('https://github.com/', '')
                      )
                    ) : (
                      <p className='missing'>Repository not recorded</p>
                    )}
                    {p.tunnelUrl ? (
                      external(p.tunnelUrl, 'Cloudflare tunnel')
                    ) : (
                      <>
                        {external(
                          'https://dash.cloudflare.com/',
                          'Open Cloudflare',
                          'Find the project’s tunnel'
                        )}
                        <p className='missing'>Direct tunnel link needed</p>
                      </>
                    )}
                    {p.resources.map((r, i) => (
                      <div key={i}>{external(r.url, r.label)}</div>
                    ))}
                    <span className='hosting'>
                      Hosted on <strong>{p.hosting || 'Not recorded'}</strong>
                    </span>
                  </div>
                </div>
                {p.notes && (
                  <details>
                    <summary>Project notes</summary>
                    <p>{p.notes}</p>
                  </details>
                )}
              </article>
            ))}
          </section>
        ) : (
          <section aria-label='Hostnames'>
            <div className='table-wrap'>
              <table>
                <thead>
                  <tr>
                    <th>Hostname</th>
                    <th>Project</th>
                    <th>Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  {hostnames.map((d) => (
                    <tr key={d.project + d.hostname}>
                      <td>{external(`https://${d.hostname}`, d.hostname)}</td>
                      <td>{d.project}</td>
                      <td>{d.purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        <footer>
          Links are recorded inventory. Availability is not monitored.
        </footer>
      </main>
      {editing && (
        <ProjectEditor
          project={editing === 'new' ? null : editing}
          close={() => setEditing(null)}
          saved={async (message) => {
            await client.invalidateQueries({ queryKey: ['projects'] })
            setNotice(message)
            setEditing(null)
          }}
        />
      )}
    </div>
  )
}
function ProjectEditor({
  project,
  close,
  saved
}: {
  project: Project | null
  close: () => void
  saved: (message: string) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<ProjectInput>(() =>
    project
      ? {
          name: project.name,
          description: project.description,
          category: project.category,
          repository: project.repository ?? '',
          tunnelUrl: project.tunnelUrl ?? '',
          hosting: project.hosting,
          notes: project.notes,
          domains: project.domains,
          resources: project.resources
        }
      : { ...blank, domains: [], resources: [] }
  )
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [deleting, setDeleting] = useState(false)
  useEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  function field<K extends keyof ProjectInput>(key: K, value: ProjectInput[K]) {
    setDraft((d) => ({ ...d, [key]: value }))
    setError('')
  }
  async function save(e: FormEvent) {
    e.preventDefault()
    const parsed = projectInput.safeParse(draft)
    if (!parsed.success) {
      setError(parsed.error.issues[0].message)
      return
    }
    setBusy(true)
    setError('')
    try {
      await api(
        project
          ? `/api/projects/${encodeURIComponent(project.id)}`
          : '/api/projects',
        project ? 'PUT' : 'POST',
        project ? { ...parsed.data, version: project.version } : parsed.data
      )
      await saved(project ? 'Project saved.' : 'Project added.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project.')
    } finally {
      setBusy(false)
    }
  }
  async function remove() {
    if (!project) return
    setBusy(true)
    setError('')
    try {
      await api(`/api/projects/${encodeURIComponent(project.id)}`, 'DELETE', {
        version: project.version
      })
      await saved('Project deleted.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete project.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog
      ref={dialog}
      className='editor'
      onCancel={(e) => {
        if (busy) e.preventDefault()
        else close()
      }}
      aria-labelledby='editor-title'
    >
      <form onSubmit={(e) => void save(e)} noValidate>
        <div className='editor-heading'>
          <h2 id='editor-title'>{project ? 'Edit project' : 'Add project'}</h2>
          <button
            type='button'
            className='quiet-button'
            disabled={busy}
            onClick={close}
          >
            Close
          </button>
        </div>
        <div className='editor-fields'>
          <label>
            Project name
            <input
              autoFocus
              value={draft.name}
              onChange={(e) => field('name', e.target.value)}
              maxLength={120}
              required
            />
          </label>
          <label>
            Description
            <textarea
              value={draft.description}
              onChange={(e) => field('description', e.target.value)}
              maxLength={500}
              rows={2}
            />
          </label>
          <div className='field-grid'>
            <label>
              Category
              <select
                value={draft.category}
                onChange={(e) =>
                  field('category', e.target.value as ProjectInput['category'])
                }
              >
                <option value='website'>Website</option>
                <option value='app'>App</option>
                <option value='infrastructure'>Infrastructure</option>
              </select>
            </label>
            <label>
              Hosting
              <input
                value={draft.hosting}
                onChange={(e) => field('hosting', e.target.value)}
              />
            </label>
          </div>
          <label>
            GitHub repository URL
            <input
              type='url'
              value={draft.repository ?? ''}
              placeholder='https://github.com/owner/repository'
              onChange={(e) => field('repository', e.target.value)}
            />
          </label>
          <label>
            Cloudflare tunnel URL
            <input
              type='url'
              value={draft.tunnelUrl ?? ''}
              placeholder='Paste the direct link from Cloudflare'
              onChange={(e) => field('tunnelUrl', e.target.value)}
            />
          </label>
          <fieldset>
            <legend>Hostnames</legend>
            <p className='field-hint'>
              Enter hostnames without https or a path.
            </p>
            {draft.domains.map((d, i) => (
              <div className='repeat-row' key={i}>
                <label>
                  Hostname {i + 1}
                  <input
                    value={d.hostname}
                    placeholder='app.example.com'
                    onChange={(e) =>
                      field(
                        'domains',
                        draft.domains.map((v, n) =>
                          n === i ? { ...v, hostname: e.target.value } : v
                        )
                      )
                    }
                  />
                </label>
                <label>
                  Purpose {i + 1}
                  <input
                    value={d.purpose}
                    placeholder='Website, authentication…'
                    onChange={(e) =>
                      field(
                        'domains',
                        draft.domains.map((v, n) =>
                          n === i ? { ...v, purpose: e.target.value } : v
                        )
                      )
                    }
                  />
                </label>
                <button
                  type='button'
                  className='text-button'
                  aria-label={`Remove hostname ${i + 1}`}
                  onClick={() =>
                    field(
                      'domains',
                      draft.domains.filter((_, n) => n !== i)
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type='button'
              className='quiet-button'
              onClick={() =>
                field('domains', [
                  ...draft.domains,
                  { hostname: '', purpose: 'Website' }
                ])
              }
            >
              Add hostname
            </button>
          </fieldset>
          <fieldset>
            <legend>Helpful links</legend>
            {draft.resources.map((r, i) => (
              <div className='repeat-row' key={i}>
                <label>
                  Link label {i + 1}
                  <input
                    value={r.label}
                    placeholder='Logs, hosting, DNS…'
                    onChange={(e) =>
                      field(
                        'resources',
                        draft.resources.map((v, n) =>
                          n === i ? { ...v, label: e.target.value } : v
                        )
                      )
                    }
                  />
                </label>
                <label>
                  Link URL {i + 1}
                  <input
                    type='url'
                    value={r.url ?? ''}
                    onChange={(e) =>
                      field(
                        'resources',
                        draft.resources.map((v, n) =>
                          n === i ? { ...v, url: e.target.value } : v
                        )
                      )
                    }
                  />
                </label>
                <button
                  type='button'
                  className='text-button'
                  aria-label={`Remove link ${i + 1}`}
                  onClick={() =>
                    field(
                      'resources',
                      draft.resources.filter((_, n) => n !== i)
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type='button'
              className='quiet-button'
              onClick={() =>
                field('resources', [...draft.resources, { label: '', url: '' }])
              }
            >
              Add helpful link
            </button>
          </fieldset>
          <label>
            Notes
            <textarea
              value={draft.notes}
              onChange={(e) => field('notes', e.target.value)}
              rows={3}
              maxLength={5000}
            />
          </label>
        </div>
        {error && (
          <p role='alert' className='error-panel'>
            {error}
          </p>
        )}
        <div className='editor-actions'>
          {project && (
            <button
              type='button'
              className='danger-button'
              disabled={busy}
              onClick={() => setDeleting(true)}
            >
              Delete project
            </button>
          )}
          <button
            type='button'
            className='quiet-button'
            onClick={close}
            disabled={busy}
          >
            Cancel
          </button>
          <button type='submit' className='primary-button' disabled={busy}>
            {busy ? 'Saving…' : 'Save project'}
          </button>
        </div>
        {deleting && (
          <div className='delete-confirm'>
            <p>
              Delete {project?.name} and all its recorded hostnames? This cannot
              be undone.
            </p>
            <button
              type='button'
              className='danger-button'
              disabled={busy}
              onClick={() => void remove()}
            >
              Confirm deletion
            </button>
            <button
              type='button'
              className='quiet-button'
              onClick={() => setDeleting(false)}
            >
              Keep project
            </button>
          </div>
        )}
      </form>
    </dialog>
  )
}
