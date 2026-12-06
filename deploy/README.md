# Herman deployment

Sitebook is prepared for Herman, but no production domain or host environment
has been provisioned and no automatic release workflow is installed.

1. Create a dedicated Postgres database and separate migration owner/runtime roles.
   Grant the runtime role DML on the app tables only. Include this database in
   the host's backup and restore checks.
2. Choose a hostname; add its Caddy upstream and Cloudflare tunnel route, with
   the app port accessible only to the internal container network. The trusted
   `cf-connecting-ip` header must come from Cloudflare, not a public origin port.
3. Store runtime configuration in a protected host env file outside the checkout.
   `APP_ORIGIN` and `BETTER_AUTH_URL` must match and use HTTPS. Set a stable random
   `BETTER_AUTH_SECRET` of at least 32 characters and an explicit verified-email
   allowlist in `AUTH_ALLOWED_EMAILS`.
4. Authenticate the sender domain in Brevo and provide its API key. Email code
   and magic-link sign-in create an account only for an allowlisted address.
5. Build with `docker build -t sitebook:<revision> .`. The image verifies sharp's
   JPEG codec during the build. It runs as the unprivileged `bun` user.
6. Before swapping images, run `bun server/migrate.ts` inside the new image with
   the database owner's DATABASE_URL. Use the restricted role at app runtime.
7. Launch with the protected env file, on port 4321 inside the host network;
   check sign-in and persistence. Open Sitebook and click **Import starter
   inventory** once. Fill in account-specific tunnel links from Cloudflare.

Migrations are additive. Back up before an eventual schema contraction. Keep
at least the previous image for rollback; do not reverse additive migrations.
Never build with `.env`, Brevo keys, auth secrets or a production database.
