# Herman deployment

Shinning deploys through deploy-core's signed release service, like the other
Herman apps. The deploy-core side (registration, receiver, migration hooks and
acceptance) lives in `kylescudder/deploy-core` under `docs/shinning.md`, which is
the authoritative adoption checklist. This repository supplies the release.

## What a release does

1. `release.yml` runs on every push to `main`. It reuses `check.yml`, builds
   `linux/amd64` and `linux/arm64` images on GitHub-hosted runners, publishes a
   multi-platform manifest to `ghcr.io/kylescudder/shinning`, attests its digest
   and labels it with the source repository and exact commit.
2. When `DEPLOY_ENABLED` is `true`, the protected `production` environment
   checks the deploy hook is behind Cloudflare Access, then posts the digest,
   revision, timestamp and a temporary registry token, signed with
   `X-Shinning-Signature`.
3. Herman verifies the attestation, backs up the database, runs
   `bun server/migrate.ts` from the new image with the owner role, swaps the
   container and runs read-only acceptance inside it (`/healthz` revision,
   signed-out 401s and the sign-in page).
4. The workflow succeeds only when the hook reports this image **and** revision
   as deployed and the public `/healthz` reports the same commit.

## GitHub settings

Repository variables:

| Variable                 | Value                                                  |
| ------------------------ | ------------------------------------------------------ |
| `DEPLOY_ENABLED`         | `true` once host adoption is complete                  |
| `SHINNING_BASE_URL`      | Public HTTPS app origin, no trailing slash             |
| `SHINNING_DEPLOY_ORIGIN` | HTTPS origin of the Access-protected deploy hook route |

`production` environment secrets (main branch only, protected):

| Secret                    | Value                                                    |
| ------------------------- | -------------------------------------------------------- |
| `DEPLOY_WEBHOOK_SECRET`   | Same value as the host's `secrets/deploy_webhook_secret` |
| `CF_ACCESS_CLIENT_ID`     | Cloudflare Access service token ID for the hook          |
| `CF_ACCESS_CLIENT_SECRET` | Cloudflare Access service token secret                   |

GitHub never holds database, Better Auth or Brevo credentials.

## Runtime

- Runtime settings live in the host's protected `app.env` (see the README's
  Runtime configuration table). `APP_ORIGIN` and `BETTER_AUTH_URL` must match
  and use HTTPS. The app uses the restricted `shinning` role; only migrations
  use `shinning_owner`.
- The container runs read-only with a small `/tmp` tmpfs, no capabilities, as
  the unprivileged `bun` user. The image's HEALTHCHECK fetches `/auth/sign-in`
  and `/healthz` on loopback.
- Route the app hostname through Caddy to `shinning-web:4321`. Keep the port
  private so `cf-connecting-ip` is trusted only from Cloudflare.
- After the first deploy, sign in, click **Import 28 projects**.
- Tunnel links come from `CLOUDFLARE_TUNNEL_URLS` in `app.env`. They include the
  Cloudflare account ID, so keep them out of this public repository.

Migrations are additive and must stay compatible with the previous image.
Failed first deployments stop the app; migrations are not reversed. Never build
with `.env`, Brevo keys, auth secrets or a production database.
