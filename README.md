# Sitebook

A personal directory of projects, hostnames, GitHub repositories and infrastructure. No public hostname is configured.

## Development

Use Bun 1.4.4. Install with `bun install --frozen-lockfile`, then run `bun run dev`.
Open http://localhost:4321. No environment variables or database are required.

## Checks

See [CONTRIBUTING.md](CONTRIBUTING.md). Run `bun run typecheck`, `bun run lint`,
`bun run format:check`, and `bun run test`. The tests build the static site and
exercise search, filtering, missing details, and inventory downloads on desktop
and mobile Chromium. Install the test browser with `bunx playwright install chromium`.

## Database

This is a static Astro directory. The versioned inventory in
`src/data/projects.json` is its source of truth; there is no database.

## Deployment

`bun run build` produces `dist/` for static hosting. Keep the site private:
the inventory contains personal infrastructure details. No automatic Herman
release is configured. Add an authenticated reverse proxy before hosting it
on a public domain. The Dockerfile serves on port 8080.

## Inventory

Add or edit a project in `src/data/projects.json` and rebuild. Each entry has
an ID, name, description, category (`app`, `website`, or `infrastructure`),
repository URL (or `null`), hosting label, tunnel URL (or `null`), domains and notes.
Domain purposes describe how a hostname is used; they do not assert live health.

The starter includes hostnames from the supplied Cloudflare screenshot and
repository identities recorded in T3. It is not a complete Cloudflare import.
Use an account-specific URL copied from the Cloudflare dashboard for `tunnelUrl`;
until recorded, the directory opens the dashboard and flags the missing link.
Use “Download inventory” to export the currently built registry. Search and
filters do not modify it. Updates are made in Git, not in the browser.

## Runtime configuration

None. No API keys or provider credentials are used or stored.
