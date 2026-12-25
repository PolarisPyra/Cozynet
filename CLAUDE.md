# Cozynet monorepo

@./AGENTS.md

- `backend/`: Diana, the Go/PostgreSQL game server (port of ARTEMiS). See `backend/CLAUDE.md`.
- `frontend/`: Cozynet, a Hono API and React SPA that reads the backend's database. See `frontend/CLAUDE.md`.
- `docs/deployment.md`: fresh VPS setup. `docs/ci-cd.md`: GitHub Actions. `docs/versioning.md`: DB version catalog, policy & gating.
- `scripts/install.sh`: guided install on a fresh server (also updates one). `add-cabinet.sh` and `make-admin.sh` run on the
  server, `setup-game.sh` on the gaming PC. `lib.sh` has the shared prompts: every answer can come from a variable.
- `scripts/setup-server.sh`: installs the root release helpers and their sudoers rule (user runs it, needs sudo).
- `scripts/setup-ci.sh`: one-time GitHub Actions setup (secrets, deploy key, Tailscale).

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
  - every push to `main` diffs changes since the last `YY.M.N` release tag, runs checks, deploys changed halves, and publishes a release automatically
  - diffing from the last release tag means a fix push after a failed run automatically picks up any half that hasn't deployed yet
  - `deploy-frontend` waits for `deploy-backend`, so migrations land first
  - the shared ssh/Tailscale steps are in `.github/actions/vps-access`
  - the check jobs build the release tarballs; the deploy jobs only upload them and run the
    server's root helper (`diana-release` or `cozynet-release`) with `sudo -n`
- There are no deploy scripts or manual deploys. Releases only come from pushing to `main`.
  `make watch` tracks the latest CI run with a live progress bar; `make rollback|status [TARGET=both|backend|frontend]`
  runs operational rollback or status checks through `gh`.
- After editing `backend/deploy/diana-release.sh` or `frontend/deploy/cozynet-release.sh`, the user must run
  `scripts/setup-server.sh`; deploys fail with a drift error until then.

- Push straight to `main` (keep `main` green and deployable; gate unfinished work behind DB policy/role toggles rather than long-lived branches).
  Each push that deploys becomes a GitHub release and a Discord post, with
  notes in Patchwork's format built from the commit titles (`scripts/release.py`).
- Commit titles follow Conventional Commits, like Patchwork's PR titles: `fix(ui): keep the sidebar pill one size`.
  Types: feat, fix, perf, refactor, style, docs, test, build, ci, chore, revert. `.githooks/commit-msg` checks it
  (`make setup` turns it on).

## Rules

- The repo is public: no host names, addresses or domains of the user's server. The ssh name comes from
  `git config cozynet.host`, other notes go in `CLAUDE.local.md` (gitignored).
- The game server (ports 80/8443/22345) must not use SSL or go through Cloudflare's proxy. Cabinets connect by IP.
- Claude has no sudo on the VPS.
