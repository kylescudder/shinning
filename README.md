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
bunx --no-install playwright install chromium webkit
bun run test:e2e
bun run build
```

`test` and `test:e2e` create and remove a disposable Postgres cluster. Homebrew
Postgres (`initdb`, `pg_ctl`) must be on PATH. They never use `.env`'s database:
`E2E_DATABASE_URL`, if supplied, must name a local disposable `shinning_e2e*`
database.

- **`bun run test`** runs the Bun suites in `server/` and `client/` through
  `scripts/bun-suite.ts`. It fails on any failed or skipped test, on fewer
  tests than each suite's minimum, and on a test file no runner picks up. The
  database tests use the real Better Auth instance and handlers; only the email
  senders are replaced, so tests can read the codes and links.
- **`bun run test:e2e`** runs those, builds, then runs Playwright against the
  production server in desktop, mobile and WebKit iPhone projects. Pass
  `--browser-only` to skip the Bun suites; extra arguments go to Playwright.
  An unfiltered run must also pass `e2e/check-results.ts`: no failed, skipped
  or flaky tests, and at least its minimum count.
- Accounts are throwaway, with random addresses and passwords. Browser tests
  sign in through the real forms; there is no test authentication route.
  Email goes to a local stand-in for Brevo's API (`e2e/brevo.ts`, through
  `BREVO_API_URL`), so email-code, magic-link and password-reset journeys run
  in the browser and nothing is mailed.
- Raise the minimums in `scripts/bun-suite.ts` and `e2e/check-results.ts` when
  adding tests. ESLint refuses committed `.only`, `.skip`, `.todo` and
  `.fixme` in test files.
- Screenshots, the HTML report and JUnit results live in ignored `artifacts/`;
  CI uploads them as `test-evidence`.

Not covered automatically: real email delivery through Brevo, passkeys on a
device, Cloudflare and HTTPS-only cookie behaviour, and iOS Safari itself (the
iPhone project runs WebKit).

## Database

Drizzle owns `src/server/schema.ts`. Generate changes with `bun run db:generate`,
commit the generated migration and apply with `bun run db:migrate`. Never edit
an applied migration. Migrations are additive; removing a column takes two
releases: stop using it, then drop it after the first release is live.

Projects belong to the signed-in user. Reads and writes require a verified,
still-allowlisted email. Domains are updated atomically with their project.
Version checks refuse stale edits rather than overwriting another tab's work.

## Deployment

Pull requests run **CI** (typecheck, lint, formatting, integration and browser
tests). Every push to `main` runs **Release**: the same checks, then a
multi-platform image published to `ghcr.io/kylescudder/shinning` with an attested
digest and the commit baked in as its revision. Herman's deploy-core pulls that
digest, backs up, migrates and swaps the container; no source is built on Herman.

Automatic deploys are on, so merging to `main` updates the live site. To pause
them, set the repository variable `DEPLOY_ENABLED` to `false`. Host adoption and
the GitHub settings are in [deploy/README.md](deploy/README.md).
`GET /healthz` returns `{"ok":true,"revision":"…"}` when Postgres is reachable
and 503 otherwise; the image's HEALTHCHECK uses it.

## Managing projects

Use **Add project** or **Edit** to save hostnames, links and notes. **Missing
links** lists projects without a GitHub repository link or a Cloudflare tunnel
link. **Download JSON** exports all saved projects, even when filters are active.

Each project links to the Cloudflare tunnel its host uses, set in
`CLOUDFLARE_TUNNEL_URLS`; a tunnel link saved on the project replaces it. Only
projects hosted on Herman or Forge are expected to have one. Projects also link
to the Cloudflare DNS records of each domain they use. Those hosts and domains
are listed in `src/lib/cloudflare.ts`.

**Update projects** adds anything missing from Shinning’s saved list, including
previously deleted imports. It refreshes imported projects you haven’t edited,
then reloads all your saved projects. Your edits and manually added projects
stay intact. In an empty directory the same button reads **Import 28 projects**.
If loading fails, **Try again** only retries the read.

The list in `src/data/projects.json` contains 28 projects and 92 hostnames
as of 28 December 2026, plus the Wedding Picture Uploader deployment hostname
added on 1 January 2027. It covers Herman’s Caddy routes, the `herman` and
`forge-udms` Cloudflare tunnels, and DNS records for other hosts. Importing
uses this file. Changes in Cloudflare won’t appear automatically.

## Checking CD runs

Each project with a GitHub repository shows its newest CD run and status on the
card. That is one run across all its CD workflows, so an older failure in
another workflow appears only in the history. Cards check GitHub as they scroll
into view, and **Update projects** checks again.

Expand **CD runs** for the history. **Refresh** checks GitHub again.
Each workflow lists up to ten recent runs, newest first. Follow a run number to
inspect the jobs and logs. The failure count covers the displayed runs, using
the latest attempt of each run.

Shinning looks for CD, deploy, deployment or release in workflow names and
filenames. It checks up to six matching workflows among the first 100 and
excludes pull request events from each workflow’s 20 most recent runs.
**GitHub Actions** opens the full repository history.

The comparison uses GitHub’s last successful deployment per environment among
the five most recent production records in the latest 30 deployments. It
recognises prod and production, including names like marketing-production.
A run gets an environment label only when its ID and commit both match the
deployment. GitHub records can lag manual changes or rollbacks. Shinning
doesn’t probe project hosts.

Public repositories work anonymously within GitHub’s rate limit of 60 requests
an hour. Scrolling through a directory of 25 repositories can use most of that.
To raise it, or for private repositories, set `SHINNING_GITHUB_TOKEN` at runtime
to a fine-grained token with read access to Actions and Deployments. Limit it to
repositories whose run metadata every allowlisted user may see. Anyone on the
allowlist can add a project with a link to one of those repositories.

## Runtime configuration

| Variable                 | Required | Purpose                                                        |
| ------------------------ | -------- | -------------------------------------------------------------- |
| `DATABASE_URL`           | yes      | App Postgres role; use the migration owner only for migrations |
| `APP_ORIGIN`             | yes      | App origin; HTTPS in production                                |
| `BETTER_AUTH_URL`        | yes      | Must equal APP_ORIGIN                                          |
| `BETTER_AUTH_SECRET`     | yes      | Stable random secret, at least 32 characters                   |
| `BREVO_API_KEY`          | yes      | Transactional email, runtime only                              |
| `BREVO_API_URL`          | no       | Defaults to Brevo's API; tests point it at a local stand-in    |
| `AUTH_EMAIL_FROM`        | yes      | Sender on a domain authenticated in Brevo                      |
| `AUTH_EMAIL_DAILY_LIMIT` | yes      | Daily budget, normally 40                                      |
| `AUTH_ALLOWED_EMAILS`    | yes      | Nonempty comma-separated verified-email allowlist              |
| `PORT`                   | no       | Listen port, defaults to 4321                                  |
| `NODE_ENV`               | no       | development, test or production                                |
| `CLOUDFLARE_TUNNEL_URLS` | no       | Dashboard link for each host's tunnel: `Host=URL,Host=URL`     |
| `SHINNING_GITHUB_TOKEN`  | no       | Read-only GitHub access for CD runs                            |
| `SHINNING_REVISION`      | no       | Baked into release images; never set on the host               |

No credentials are sent to the browser or embedded in builds. Sign-up is closed;
password, email code, magic link and passkey are available. Profile supports a
photo, names, password management and passkeys. Photos are processed to 256px
JPEGs and stored in Postgres. Removing an email revokes access on the next
protected request. Real email delivery and physical-device passkeys require
production verification.
