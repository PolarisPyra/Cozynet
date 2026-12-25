# CI/CD

The repo uses **trunk-based development** with one workflow, `.github/workflows/ci.yml`.
Every push to `main` checks what changed since the last release tag, deploys the changed halves
to the VPS, and publishes a GitHub release automatically. It is the only way releases reach the
server: there are no deploy scripts, no manual deploy button, and nothing is built on the PC or the VPS.

## What runs

| Job | Runs when | What it does |
|---|---|---|
| `changes` | always | diffs from the last `YY.M.N` release tag (or base branch on PRs) to work out which halves changed (`.md` files and `backend/docs` don't count) |
| `backend-check` | `backend/` changed since the last release tag, or the workflow changed in the push | gofmt, go vet, go test against PostgreSQL, Linux build, `bash -n` on the scripts; uploads the `backend-release` artifact |
| `frontend-check` | `frontend/` or `backend/internal/db/migrations` changed since the last release tag, or the workflow changed in the push | typecheck, build, `bash -n`, packs `dist/`, `build/` and the production `node_modules` as the `frontend-release` artifact, and PREPAREs every SQL query against the schema built from the backend's migrations in the same commit |
| `deploy-backend` | push to `main` where `backend/` changed since the last release tag and checks passed (or manual `rollback`/`status`) | uploads the artifact; `diana-release` backs up, migrates, restarts, health-checks and switches back on failure |
| `deploy-frontend` | push to `main` where `frontend/` changed since the last release tag, checks passed, and backend deploy didn't fail (or manual `rollback`/`status`) | uploads the artifact; `cozynet-release` switches, restarts, health-checks and switches back on failure |
| `release` | push to `main` where something deployed and nothing failed | `scripts/release.py` publishes a GitHub release with a changelog, then starts `announce.yml`, which posts its link to Discord |

The artifact a deploy ships is the one its check job built and tested, kept for 14 days. Each
deploy job ends with the server's release list in the run summary.

- Because `changes` diffs against the last `YY.M.N` release tag on `main`, if a push touches both
  halves and fails CI before deploying, the follow-up fix push automatically checks and deploys
  both undeployed halves in order (backend first, then frontend).
- The frontend deploys after the backend, so a commit that adds a migration and the queries
  that use it gets the migration in first. If the backend deploy fails, the frontend isn't
  deployed.
- A change to the migrations alone runs the frontend's SQL check, so a schema change that
  breaks a frontend query fails CI.
- Pull requests run the checks only. Forks never see the deploy secrets.
- Deploys of the same half queue instead of overlapping.
- The deploy jobs are off until the repo variable `DEPLOY_ENABLED` is `true`. `scripts/setup-ci.sh` sets it.
- **Operational dispatch:** Actions → CI → Run workflow supports `status` and `rollback` only
  (target `both`, `backend` or `frontend`). From the PC, `make watch` tracks the live push run
  with a progress bar, and `make rollback` / `make status` (`TARGET=backend` or `TARGET=frontend`
  for one half) run operational actions through `gh`.
- The frontend's lint isn't part of the checks yet: `pnpm lint` reports 70 old errors.

## Releases and changelogs

Each push to `main` that deploys either half becomes a GitHub release, versioned `YY.M.N`. The notes look like Patchwork's: "What's Changed", then one line
per commit since the last release with its link.
Commit titles are those lines, so they follow Conventional Commits (`fix(ui): keep the sidebar pill one size`);
`.githooks/commit-msg` rejects other titles once `make setup` (or `git config core.hooksPath .githooks`) has turned it on.

- If no commit changed the website or the game server, there's no release. Those commits go into the next one.
- `scripts/release.py --dry-run` prints what the next release would say.
- GitHub doesn't let CI tag a commit that changes `.github/workflows`. If the `release` job fails for
  that reason, everything is already deployed: run `scripts/release.py` from your PC to publish it.
- Post a release to Discord again: `gh workflow run announce.yml -f tag=26.12.0`.

## How the runner reaches the server

The VPS only accepts ssh over Tailscale, on port 2222. Each deploy job uses
`.github/actions/vps-access`, which:

1. joins the tailnet as an ephemeral node tagged `tag:ci`, using a Tailscale OAuth client
2. sets up ssh as your user with a deploy key that only works from tailnet addresses
   (`from="100.64.0.0/10,..."`) and can't forward ports or get a terminal (`restrict`)
3. checks the server against a stored host key (`StrictHostKeyChecking yes`)

Installing a release needs root. The deploy doesn't get a root shell: it can run two fixed
commands with `sudo -n`, allowed by `/etc/sudoers.d/release-helpers`:

| Helper | Source | Checks and does |
|---|---|---|
| `/usr/local/sbin/diana-release` | `backend/deploy/diana-release.sh` | only `bin/`, `data/`, `deploy/`, no links; backs up the database first; puts the old release back if migrations or the health check fail |
| `/usr/local/sbin/cozynet-release` | `frontend/deploy/cozynet-release.sh` | only `dist/`, `build/`, `node_modules/`, `package.json`, `pnpm-lock.yaml`, no links; releases owned by `root:cozynet`; puts the old release back if `/api/` doesn't answer 401 |

Both take `install <tarball> <id> <keep>`, `rollback` and `status`. CI can't change them. Before
each deploy the job compares the installed helper with the one in the commit and stops with
"run scripts/setup-server.sh" if they differ.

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

### 2. The release helpers **(PC, asks for your sudo password once)**

```sh
scripts/setup-server.sh      # or: make setup-server
```

The first time it asks for the server's ssh name and saves it in your clone (`git config cozynet.host`).

It installs both helpers and the sudoers rule, and removes the old `/etc/sudoers.d/diana-release`.
Run it again whenever either helper changes. CI doesn't update them; only you can, because
they run as root. `make setup` runs this step and the next one.

### 3. GitHub secrets and variables **(PC, once)**

```sh
scripts/setup-ci.sh      # or: make setup-ci
```

It:
- creates the `production` environment, limited to `main`
- makes a deploy key (`github-actions-diana`) and adds it to `~/.ssh/authorized_keys` on the VPS,
  removing any older `github-actions-diana` or `github-actions-cozynet` key
- stores the host key and address
- asks for the Tailscale client ID and secret
- copies `CDN_URL` and `TURNSTILE_SITE_KEY` from `frontend/.env.production.local`
- turns deploys on

Running it again rotates the deploy key.

| Name | Kind | Where |
|---|---|---|
| `SSH_PRIVATE_KEY`, `SSH_KNOWN_HOSTS`, `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` | secret | environment `production` |
| `DISCORD_RELEASE_WEBHOOK_URL` (optional) | secret | environment `production`; set it with `gh secret set DISCORD_RELEASE_WEBHOOK_URL --env production` |
| `SSH_HOST`, `SSH_PORT`, `SSH_USER` | variable | environment `production` |
| `DEPLOY_ENABLED` | variable | repo |
| `CDN_URL`, `TURNSTILE_SITE_KEY` | variable | repo |

**Optional:** to approve each deploy by hand, go to Settings → Environments → production →
Required reviewers.

## Day to day

| What | How |
|---|---|
| Deploy | `git push origin main` (CI checks, deploys changed halves since last release tag, and tags a release automatically) |
| Watch live CI progress | `make watch` (or `make watch RUN=<id>`) |
| Roll back | `make rollback TARGET=backend` (or `frontend`), or Actions → CI → Run workflow → `rollback` |
| What's live | `make status`, or the summary of the last deploy run |
| A helper changed | `scripts/setup-server.sh` before pushing |
| Turn deploys off | `gh variable set DEPLOY_ENABLED --body false` |
| Rotate the deploy key | `scripts/setup-ci.sh` again |
| Revoke the deploy key | delete its `github-actions-diana` line from `~/.ssh/authorized_keys` on the VPS |
| Database backup from a deploy | `/var/backups/diana/aime-<time>.dump`, next to the nightly ones |

## Troubleshooting

| Symptom | Cause |
|---|---|
| Deploy jobs skipped | `DEPLOY_ENABLED` isn't `true`, the run wasn't on `main`, or that half didn't change |
| Frontend deploy skipped after a backend change | the backend check or deploy failed |
| Tailscale step fails | OAuth client is missing the Auth Keys write scope or `tag:ci`, or `tag:ci` has no `tagOwners` entry |
| ssh times out | the policy doesn't let `tag:ci` reach the VPS on tcp:2222 |
| `Host key verification failed` | the VPS's host key changed; run `scripts/setup-ci.sh` again |
| `sudo: a password is required` | a helper or `/etc/sudoers.d/release-helpers` is missing: `scripts/setup-server.sh` |
| `... is missing or differs from ...` | a helper changed in the repo but not on the server: `scripts/setup-server.sh`, then re-run the job |
| Deploy fails at "Download" | the check job's artifact expired (14 days); re-run the whole workflow |
| `backup failed, nothing changed` | `diana-backup.service` failed: `journalctl -u diana-backup` on the VPS |
