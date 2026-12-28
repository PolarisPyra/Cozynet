# Cozynet monorepo

@./AGENTS.md

- `backend/`: Diana, the Go/PostgreSQL game server (port of ARTEMiS). See `backend/CLAUDE.md`.
- `frontend/`: Cozynet, a Hono API and React SPA that reads the backend's database. See `frontend/CLAUDE.md`.
- `docs/deployment.md`: fresh VPS setup. `docs/versioning.md`: DB version catalog, policy & gating.
- `./setup.sh`: streamlined one-command fresh VPS bootstrap (install, harden, optional HTTPS title server, health check; local or `--host`).
- `./deploy.sh`: single consolidated master install, deployment, and ops script (installed on the VPS as `/usr/local/sbin/diana-deploy`).

The repo is PolarisPyra/Cozynet. Until 2026-12 the halves were two repos (the server was PolarisPyra/diana).
Both histories are kept here (`git log -- frontend/...` works).

## Changes that cross both halves

- The schema, including `cozynet_*` tables, is in `backend/internal/db/migrations` (goose, embedded in the binary).
  The frontend never runs DDL.
- After changing SQL in `frontend/src/server` or a migration, run the frontend's SQL check against a
  freshly migrated database: `cd frontend && DATABASE_URL=... pnpm run check:sql`. Locally that's
  `postgres://aime:aime@127.0.0.1:55432/aime`.

## Deploying

- Deployments are run locally from your workstation with `./deploy.sh`:
  - `./deploy.sh` (with no args, or `./deploy.sh [backend|frontend|both]`) detects which halves changed since live VPS releases, commits (prompting for a Conventional Commit message if dirty) and pushes to `main`, auto-syncs `/usr/local/sbin/diana-deploy` and configs if needed, builds and atomically deploys (backend before frontend when both change), and publishes a `YY.M.N` GitHub release + Discord announcement (`--no-announce` to skip; configure webhook once with `./deploy.sh config discord`)
  - operational `menu`, `deploy`, `announce`, `health`, `versions`, `rollback`, `service`, `config`, `logs`, and `backup` commands all run through `./deploy.sh`

- Push straight to `main` (keep `main` green and deployable; gate unfinished work behind DB policy/role toggles rather than long-lived branches).
- Commit titles follow Conventional Commits, like Patchwork's PR titles: `fix(ui): keep the sidebar pill one size`.
  Types: feat, fix, perf, refactor, style, docs, test, build, ci, chore, revert. `.githooks/commit-msg` checks it
  (`git config core.hooksPath .githooks` turns it on).

## Rules

- The repo is public: no host names, addresses or domains of the user's server. The ssh name comes from
  `git config cozynet.host`, other notes go in `CLAUDE.local.md` (gitignored).
- The game server (ports 80/8443/22345) must not use SSL or go through Cloudflare's proxy. Cabinets connect by IP.
- Claude has no sudo on the VPS.
