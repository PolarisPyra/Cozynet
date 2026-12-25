# Diana

Go/PostgreSQL port of ARTEMiS. It runs on a VPS (`git config cozynet.host` is its ssh name).
This is `backend/` of the monorepo (see `../CLAUDE.md`). Server setup is in `../docs/deployment.md`;
CI/CD is in `../docs/ci-cd.md`.

## Deploying

Trunk-based development: pushing to `main` automatically runs CI checks and deploys `backend/`
whenever `backend/` changed since the last release tag (`../.github/workflows/ci.yml`).
From the repo root, use `make watch` to track the live run, `make rollback TARGET=backend` to
roll back, or `make status TARGET=backend` to inspect live releases.
CI builds the release tarball once in `backend-check` and `deploy-backend` ships it. There is no deploy script or manual deploy.

- The server side is `deploy/diana-release.sh`, installed as `/usr/local/sbin/diana-release`.
  - A sudoers rule in `/etc/sudoers.d/release-helpers` lets the ssh user run it without a password.
  - After editing `deploy/diana-release.sh`, the user has to rerun `../scripts/setup-server.sh`. CI can't update it;
    it checks the installed copy's sha256 and fails the deploy if it differs.
  - Claude has no sudo on the server.
- What the helper does:
  - checks the tarball
  - unpacks it to `/opt/diana/releases/<utc-time>-<sha>`
  - runs `diana-backup.service` and stops if the backup fails
  - switches `/opt/diana/{bin,data,deploy}` and runs `diana-db migrate` as `diana`
  - restarts Diana and waits for a 200 on `http://127.0.0.1/`
  - if migrate or the health check fails, switches back and deletes the failed release
- CI keeps 5 releases.
- Config is in `/opt/diana/config` and certs in `/opt/diana/cert` (root:diana 750, unreadable without sudo).
- Migrations are embedded in the binary (`internal/db/migrations`).
- The web UI is `../frontend`. When both change, CI deploys the backend first. The Go module is `github.com/PolarisPyra/Cozynet/backend`.

## Notes

- The game server (ports 80/8443/22345) must not use SSL or go through Cloudflare's proxy. Cabinets connect by IP.
