# Shinning

A private, editable directory of projects, domains, GitHub repositories and
infrastructure links. Built with TanStack Start, React, TypeScript, Better Auth,
Drizzle and PostgreSQL. A production hostname has not been configured.

## Development

Use **Bun 1.4.4**. Install with `bun install --frozen-lockfile`. Copy
`.env.example` to `.env` and supply the runtime values below. Generate a random
auth secret locally with `bun -e 'console.log(crypto.randomUUID()+crypto.randomUUID())'`.
Use an existing local Postgres database or create a dedicated `shinning` database
with `createdb shinning` (Homebrew Postgres). Then:

```sh
bun run db:migrate
bun run dev
```

Open **http://localhost:4321**. Use an allowlisted address and email code or
magic link for the first sign-in. Add a password from Profile afterward.

## Checks

See [CONTRIBUTING.md](CONTRIBUTING.md).

```sh
bun run typecheck
bun run lint
bun run format:check
bun run test
bunx --no-install playwright install chromium
bun run test:e2e
bun run build
```

`test` and `test:e2e` create and remove a disposable Postgres cluster. Homebrew
Postgres (`initdb`, `pg_ctl`) must be on PATH. They never use `.env`'s database:
`E2E_DATABASE_URL`, if supplied, must name a local disposable `shinning_e2e*`
database. Test users have random credentials; email delivery is replaced at the
auth factory boundary in integration tests. Browser tests sign in through the
real password form and use a production build. No test authentication route is
included. Successful and failed screenshots live in ignored `artifacts/e2e/`.

## Database

Drizzle owns `src/server/schema.ts`. Generate changes with `bun run db:generate`,
commit the generated migration and apply with `bun run db:migrate`. Never edit
an applied migration. Migrations are additive; removing a column takes two
releases: stop using it, then drop it after the first release is live.

Projects belong to the signed-in user. Reads and writes require a verified,
still-allowlisted email. Domains are updated atomically with their project.
Version checks refuse stale edits rather than overwriting another tab's work.

## Deployment

Pull requests run **Check** (typecheck, lint, formatting, integration and browser
tests). Every push to `main` runs **Release**: the same checks, then a
multi-platform image published to `ghcr.io/kylescudder/shinning` with an attested
digest and the commit baked in as its revision. Herman's deploy-core pulls that
digest, backs up, migrates and swaps the container; no source is built on Herman.

The deploy step stays off until `DEPLOY_ENABLED` is `true`. Host adoption and
the GitHub settings it needs are in [deploy/README.md](deploy/README.md).
`GET /healthz` returns `{"ok":true,"revision":"…"}` when Postgres is reachable
and 503 otherwise; the image's HEALTHCHECK uses it.

## Managing your inventory

Use **Add project** and **Edit** to manage details, domains, repository and
Cloudflare tunnel URLs, notes and additional labelled links (logs, hosting,
DNS, deployments). Deletion requires confirmation. Search matches projects and
hostnames. The hostname view lists project and purpose; Needs attention lists
missing repository or tunnel links. **Download inventory** exports current
saved records, regardless of active filters.

The first-run **Import starter inventory** button imports six project groups and
sixteen hostnames from the supplied Cloudflare screenshot and local project
identities. Import is repeatable and preserves existing entries. It is not a
complete Cloudflare import or live health check. Unknown links remain explicit;
no Cloudflare/GitHub API synchronization is configured. Starter content lives in
`src/data/projects.json`; ongoing changes are saved in Postgres through the UI.

## Runtime configuration

| Variable                 | Required | Purpose                                                        |
| ------------------------ | -------- | -------------------------------------------------------------- |
| `DATABASE_URL`           | yes      | App Postgres role; use the migration owner only for migrations |
| `APP_ORIGIN`             | yes      | App origin; HTTPS in production                                |
| `BETTER_AUTH_URL`        | yes      | Must equal APP_ORIGIN                                          |
| `BETTER_AUTH_SECRET`     | yes      | Stable random secret, at least 32 characters                   |
| `BREVO_API_KEY`          | yes      | Transactional email, runtime only                              |
| `AUTH_EMAIL_FROM`        | yes      | Sender on a domain authenticated in Brevo                      |
| `AUTH_EMAIL_DAILY_LIMIT` | yes      | Daily budget, normally 40                                      |
| `AUTH_ALLOWED_EMAILS`    | yes      | Nonempty comma-separated verified-email allowlist              |
| `PORT`                   | no       | Listen port, defaults to 4321                                  |
| `NODE_ENV`               | no       | development, test or production                                |
| `SHINNING_REVISION`      | no       | Baked into release images; never set on the host               |

No credentials are sent to the browser or embedded in builds. Sign-up is closed;
password, email code, magic link and passkey are available. Profile supports a
photo, names, password management and passkeys. Photos are processed to 256px
JPEGs and stored in Postgres. Removing an email revokes access on the next
protected request. Real email delivery and physical-device passkeys require
production verification.
