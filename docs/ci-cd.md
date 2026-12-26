# CI/CD

The repo uses **trunk-based development** with one workflow, `.github/workflows/ci.yml`.
Every push to `main` checks what changed and deploys the changed halves to the VPS automatically.
Nothing is built on the PC or the VPS.

## What runs

| Job | Runs when | What it does |
|---|---|---|
| `changes` | always | diffs the push (or PR base branch) to work out which halves changed (`.md` files and `backend/docs` don't count) |
| `backend-check` | `backend/`, `scripts/`, or the workflow changed | gofmt, go vet, go test against PostgreSQL, Linux build, `bash -n` on `scripts/deploy.sh`; uploads the `backend-release` artifact |
| `frontend-check` | `frontend/`, `backend/internal/db/migrations`, or the workflow changed | typecheck, build, `bash -n`, packs `dist/`, `build/` and the production `node_modules` as the `frontend-release` artifact, and PREPAREs every SQL query against the schema built from the backend's migrations in the same commit |
| `deploy-backend` | push to `main` where `backend/` changed and checks passed (or manual `rollback`/`status`) | uploads the artifact; `diana-deploy release backend` backs up, migrates, restarts, health-checks and switches back on failure |
| `deploy-frontend` | push to `main` where `frontend/` changed, checks passed, and backend deploy didn't fail (or manual `rollback`/`status`) | uploads the artifact; `diana-deploy release frontend` switches, restarts, health-checks and switches back on failure |

The artifact a deploy ships is the one its check job built and tested, kept for 14 days. Each
deploy job ends with the server's release list in the run summary.

- The frontend deploys after the backend, so a commit that adds a migration and the queries
  that use it gets the migration in first. If the backend deploy fails, the frontend isn't
  deployed.
- A change to the migrations alone runs the frontend's SQL check, so a schema change that
  breaks a frontend query fails CI.
- Pull requests run the checks only. Forks never see the deploy secrets.
- Deploys of the same half queue instead of overlapping.
- The deploy jobs are off until the repo variable `DEPLOY_ENABLED` is `true`.
- **Operational dispatch:** Actions → CI → Run workflow supports `status` and `rollback` only
  (target `both`, `backend` or `frontend`).
- The frontend's lint isn't part of the checks yet: `pnpm lint` reports 70 old errors.

## Commit convention

Commit titles follow Conventional Commits (`fix(ui): keep the sidebar pill one size`);
`.githooks/commit-msg` rejects other titles once `git config core.hooksPath .githooks` has turned it on.

## How the runner reaches the server

The VPS only accepts ssh over Tailscale, on port 2222. Each deploy job uses
`.github/actions/vps-access`, which:

1. joins the tailnet as an ephemeral node tagged `tag:ci`, using a Tailscale OAuth client
2. sets up ssh as your user with a deploy key that only works from tailnet addresses
   (`from="100.64.0.0/10,..."`) and can't forward ports or get a terminal (`restrict`)
3. checks the server against a stored host key (`StrictHostKeyChecking yes`)

Installing a release needs root. The deploy doesn't get a root shell: it can only invoke
`/usr/local/sbin/diana-deploy` (installed from `scripts/deploy.sh`) with `release backend *` or
`release frontend *` via `sudo -n`, allowed by `/etc/sudoers.d/diana-deploy`:

| Subcommand | Checks and does |
|---|---|
| `diana-deploy release backend ...` | stages tarball in a root-only dir (TOCTOU-safe), allows only `bin/` and `data/`, no links; backs up the database first via `diana-backup.service`; puts the old release back if migrations or the health check fail |
| `diana-deploy release frontend ...` | stages tarball in a root-only dir, allows only `dist/`, `build/`, `node_modules/`, `package.json`, `pnpm-lock.yaml`, no links; releases owned by `root:cozynet`; puts the old release back if `/api/` doesn't answer 401 |

Both subcommands take `install <tarball> <id> <keep>`, `rollback` and `status`. CI can't change
`/usr/local/sbin/diana-deploy`. Before each deploy the job compares the installed binary with
`scripts/deploy.sh` in the commit and stops with "run scripts/deploy.sh sync" if they differ.

## One-time setup

### 1. Tailscale

In the admin console:

1. **Policy file:** let `tag:ci` exist and reach the VPS on its ssh port (2222 here). With the default allow-all
   policy, only `tagOwners` is needed.

   ```jsonc
   "tagOwners": { "tag:ci": ["autogroup:admin"] },
   "hosts":     { "vps": "<the tailnet IP of your server>" },
   "grants": [
     // keep your existing grants, and add:
     { "src": ["tag:ci"], "dst": ["vps"], "ip": ["tcp:2222"] }
   ]
   ```

2. **Settings → OAuth clients → Generate:**
   - Scope: **Auth Keys: write**
   - Tag: `tag:ci`
   - Keep the client ID and secret for step 3.

### 2. Sync the master deploy script **(PC, asks for your sudo password once)**

```sh
scripts/deploy.sh sync       # or: make sync
```

The first time it asks for the server's ssh name and saves it in your clone (`git config cozynet.host`).

It installs `/usr/local/sbin/diana-deploy`, systemd units, nginx configs, and `/etc/sudoers.d/diana-deploy`
(cleaning up legacy helper scripts and sudoers files). Run it again whenever `scripts/deploy.sh` changes.
CI doesn't update it; only you can, because it runs as root.

### 3. GitHub secrets and variables

Create the `production` environment in GitHub (limited to `main`), add an ed25519 deploy key
restricted to Tailscale CIDRs (`from="100.64.0.0/10,fd7a:115c:a1e0::/48",restrict`) in
`~/.ssh/authorized_keys` on the VPS, and set these secrets and variables:

| Name | Kind | Where |
|---|---|---|
| `SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS`, `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` | secret | environment `production` |
| `SSH_HOST`, `SSH_PORT`, `SSH_USER` | variable | environment `production` |
| `DEPLOY_ENABLED` | variable | repo (`true` to enable deploys) |
| `CDN_URL`, `TURNSTILE_SITE_KEY` | variable | repo |

**Optional:** to approve each deploy by hand, go to Settings → Environments → production →
Required reviewers.

## Day to day

| What | How |
|---|---|
| Deploy | `git push origin main` (CI checks and deploys changed halves automatically) |
| Health check | `scripts/deploy.sh health` (or `make health`) |
| Roll back / status | `scripts/deploy.sh rollback` / `versions`, or Actions → CI → Run workflow |
| `scripts/deploy.sh` changed | `scripts/deploy.sh sync` before pushing |
| Turn deploys off | `gh variable set DEPLOY_ENABLED --body false` |
| Revoke the deploy key | delete its `github-actions-diana` line from `~/.ssh/authorized_keys` on the VPS |
| Database backup from a deploy | `/var/backups/diana/aime-<time>.dump`, next to the nightly ones |

## Troubleshooting

| Symptom | Cause |
|---|---|
| Deploy jobs skipped | `DEPLOY_ENABLED` isn't `true`, the run wasn't on `main`, or that half didn't change |
| Frontend deploy skipped after a backend change | the backend check or deploy failed |
| Tailscale step fails | OAuth client is missing the Auth Keys write scope or `tag:ci`, or `tag:ci` has no `tagOwners` entry |
| ssh times out | the policy doesn't let `tag:ci` reach the VPS on tcp:2222 |
| `Host key verification failed` | the VPS's host key changed; update `SSH_KNOWN_HOSTS` in the `production` environment |
| `sudo: a password is required` | `/usr/local/sbin/diana-deploy` or `/etc/sudoers.d/diana-deploy` is missing: `scripts/deploy.sh sync` |
| `... is missing or differs from ...` | `scripts/deploy.sh` changed in the repo but not on the server: `scripts/deploy.sh sync`, then re-run the job |
| Deploy fails at "Download" | the check job's artifact expired (14 days); re-run the whole workflow |
| `backup failed, nothing changed` | `diana-backup.service` failed: `journalctl -u diana-backup` on the VPS |
