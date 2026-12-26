# Cozynet

Hono API and React SPA. It reads Diana's PostgreSQL database and runs on the same VPS as Diana.
This is `frontend/` of the monorepo (see `../CLAUDE.md`). Server setup is in `deploy/README.md` and
`../docs/deployment.md`; CI/CD is in `../docs/ci-cd.md`.

## Deploying

Trunk-based development: pushing to `main` automatically runs CI checks and deploys `frontend/`
whenever `frontend/` changes (`../.github/workflows/ci.yml`).

- `frontend-check` builds the release tarball: `dist/`, `build/server.js` and a `node_modules` with only the
  API's runtime deps (hoisted, hard links dereferenced). Nothing is installed on the server.
  - **Only packages the API imports at runtime go in `dependencies`.** Everything for the browser bundle or
    tooling goes in `devDependencies`, or the release gets bigger (or breaks if a server import is a devDependency).
- `CDN_URL` and `TURNSTILE_SITE_KEY` are baked into the bundle; CI reads them from repo variables.
- The server side is `../scripts/deploy.sh`, installed as `/usr/local/sbin/diana-deploy` by
  `../scripts/deploy.sh sync` (the user runs it; rerun after editing `scripts/deploy.sh`).
- Server layout:
  - Releases are in `/opt/cozynet/releases/<utc-time>-<sha>`, with `current` as a symlink to the live one.
  - Releases are owned by `root:cozynet`, mode 750/640. CI keeps 5.
  - Secrets are in `/etc/cozynet/cozynet.env`.
- Health check: `/api/` on 127.0.0.1:3000 answers 401. If it doesn't, the helper switches back and deletes the release.
- CI runs:
  - `pnpm typecheck` (must stay at 0 errors)
  - the build
  - `pnpm check:sql` against a database migrated with `../backend/internal/db/migrations` from the same commit
- Queries allowed to fail the SQL check go in `KNOWN_FAILURES` in `scripts/check-sql.ts` (currently none).
- Lint is not in CI yet: it reports 70 old errors.
- The game server is `../backend`. When both change, CI deploys the backend first.
