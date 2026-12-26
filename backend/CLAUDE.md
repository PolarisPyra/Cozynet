# Diana

Go/PostgreSQL port of ARTEMiS. It runs on a VPS (`git config cozynet.host` is its ssh name).
This is `backend/` of the monorepo (see `../CLAUDE.md`). Server setup is in `../docs/deployment.md`.

## Deploying

Deployments are run locally from the repo root via `../scripts/deploy.sh deploy backend` (or `both`).
The script cross-compiles the Linux release tarball locally, uploads it over SSH, and invokes the
installed server script atomically.

- The server side is `../scripts/deploy.sh`, installed as `/usr/local/sbin/diana-deploy`.
  - A sudoers rule in `/etc/sudoers.d/diana-deploy` lets the ssh user run `release backend *` and `release frontend *` without a password.
  - After editing `../scripts/deploy.sh`, rerun `../scripts/deploy.sh sync`; deploys check the installed copy's sha256 and fail if it differs.
  - Claude has no sudo on the server.
- What `diana-deploy release backend install` does:
  - copies the tarball into a root-only staging directory and validates every entry (no links, no `..`)
  - unpacks it to `/opt/diana/releases/<utc-time>-<sha>`
  - runs `diana-backup.service` (`/usr/local/sbin/diana-deploy backup`) and stops if the backup fails
  - switches `/opt/diana/{bin,data}` and runs `diana-db migrate` as `diana`
  - restarts Diana and waits for a 200 on `http://127.0.0.1/`
  - if migrate or the health check fails, switches back and deletes the failed release
- Keeps the last 5 releases.
- Config is in `/opt/diana/config` and certs in `/opt/diana/cert` (root:diana 750, unreadable without sudo).
- Migrations are embedded in the binary (`internal/db/migrations`).
- The web UI is `../frontend`. When deploying both, `scripts/deploy.sh` deploys the backend first. The Go module is `github.com/PolarisPyra/Cozynet/backend`.

## Notes

- The game server (ports 80/8443/22345) must not use SSL or go through Cloudflare's proxy. Cabinets connect by IP.
