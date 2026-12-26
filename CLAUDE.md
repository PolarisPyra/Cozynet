# Cozynet monorepo

@./AGENTS.md

- `backend/`: Diana, the Go/PostgreSQL game server (port of ARTEMiS). See `backend/CLAUDE.md`.
- `frontend/`: Cozynet, a Hono API and React SPA that reads the backend's database. See `frontend/CLAUDE.md`.
- `docs/deployment.md`: fresh VPS setup. `docs/ci-cd.md`: GitHub Actions. `docs/versioning.md`: DB version catalog, policy & gating.
- `scripts/deploy.sh`: single consolidated master install, deployment, and ops script (installed on the VPS as `/usr/local/sbin/diana-deploy`).

The repo is PolarisPyra/Cozynet. Until 2026-12 the halves were two repos (the server was PolarisPyra/diana).
Both histories are kept here (`git log -- frontend/...` works).

## Changes that cross both halves

- The schema, including `cozynet_*` tables, is in `backend/internal/db/migrations` (goose, embedded in the binary).
  The frontend never runs DDL.
- After changing SQL in `frontend/src/server` or a migration, run the frontend's SQL check against a
  freshly migrated database: `cd frontend && DATABASE_URL=... pnpm run check:sql`. Locally that's
  `postgres://aime:aime@127.0.0.1:55432/aime`.

## CI and deploying

- Trunk-based development with one workflow, `.github/workflows/ci.yml`:
  - every push to `main` checks changed halves and deploys them automatically (backend first, then frontend)
  - `deploy-frontend` waits for `deploy-backend`, so migrations land first
  - the shared ssh/Tailscale steps are in `.github/actions/vps-access`
  - the check jobs build the release tarballs; the deploy jobs only upload them and run the
    server's master deploy script (`/usr/local/sbin/diana-deploy release backend|frontend ...`) with `sudo -n`
- Releases flow from pushing to `main`; operational `rollback` and `status` run via GitHub Actions workflow dispatch or `scripts/deploy.sh`.
- After editing `scripts/deploy.sh`, the user must run `scripts/deploy.sh sync`; deploys fail with a drift error until then.

- Push straight to `main` (keep `main` green and deployable; gate unfinished work behind DB policy/role toggles rather than long-lived branches).
- Commit titles follow Conventional Commits, like Patchwork's PR titles: `fix(ui): keep the sidebar pill one size`.
  Types: feat, fix, perf, refactor, style, docs, test, build, ci, chore, revert. `.githooks/commit-msg` checks it
  (`git config core.hooksPath .githooks` turns it on).

## Rules

- The repo is public: no host names, addresses or domains of the user's server. The ssh name comes from
  `git config cozynet.host`, other notes go in `CLAUDE.local.md` (gitignored).
- The game server (ports 80/8443/22345) must not use SSL or go through Cloudflare's proxy. Cabinets connect by IP.
- Claude has no sudo on the VPS.
