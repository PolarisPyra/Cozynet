# Cozynet

Hono API and React SPA. It reads Diana's PostgreSQL database and runs on the same VPS as Diana.
This is `frontend/` of the monorepo (see `../CLAUDE.md`). Server setup is in `deploy/README.md` and
`../docs/deployment.md`.

## Deploying

Deployments are run locally from the repo root via `../scripts/deploy.sh deploy frontend` (or `both`).

- `scripts/deploy.sh deploy frontend` builds the release tarball: `dist/`, `build/server.js` and a `node_modules` with only the
  API's runtime deps (hoisted, hard links dereferenced). Nothing is installed on the server.
  - **Only packages the API imports at runtime go in `dependencies`.** Everything for the browser bundle or
    tooling goes in `devDependencies`, or the release gets bigger (or breaks if a server import is a devDependency).
- `CDN_URL` and `TURNSTILE_SITE_KEY` are baked into the bundle from `frontend/.env.production.local` (gitignored).
- The server side is `../scripts/deploy.sh`, installed as `/usr/local/sbin/diana-deploy` by
  `../scripts/deploy.sh sync` (rerun after editing `scripts/deploy.sh`).
- Server layout:
  - Releases are in `/opt/cozynet/releases/<utc-time>-<sha>`, with `current` as a symlink to the live one.
  - Releases are owned by `root:cozynet`, mode 750/640. Keeps the last 5 releases.
  - Secrets are in `/etc/cozynet/cozynet.env`.
- Health check: `/api/` on 127.0.0.1:3000 answers 401. If it doesn't, the helper switches back and deletes the release.
- Local checks (`make check-frontend`):
  - `pnpm typecheck` (must stay at 0 errors)
  - `pnpm run build`
  - `pnpm check:sql` against a database migrated with `../backend/internal/db/migrations` from the same commit
- Queries allowed to fail the SQL check go in `KNOWN_FAILURES` in `scripts/check-sql.ts` (currently none).
- The game server is `../backend`. When deploying both, `scripts/deploy.sh` deploys the backend first.
