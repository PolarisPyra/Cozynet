# Cozynet

An arcade network server for SEGA ALL.Net games and its web UI, in one repo.

| Folder | What | Stack |
|---|---|---|
| [`backend/`](backend/) | Diana, the game server: a Go/PostgreSQL port of ARTEMiS, plus `diana-db` (migrations, MySQL import) and `diana-read` (static data import) | Go, PostgreSQL |
| [`frontend/`](frontend/) | Cozynet, the web UI: a React SPA and the Hono API it talks to, reading the backend's database | TypeScript, React, Vite, Hono, Node |
| [`docs/`](docs/) | [deployment.md](docs/deployment.md) (fresh VPS setup) and [versioning.md](docs/versioning.md) (version catalog & policy) | |
| [`setup.sh`](setup.sh) | Streamlined one-command fresh VPS bootstrap (install, OS/SSH harden, optional HTTPS title server, and health check) | bash |
| [`deploy.sh`](deploy.sh) | Single self-contained master script for VPS install, deploy, sync, service/config management, backups, logs, health checks, and uninstall | bash |

The database schema, including the frontend's `cozynet_*` tables, lives in
`backend/internal/db/migrations`. Adding a game version usually touches both halves; keeping
them in one repo means one commit and one deploy, with the migrations applied
before the new frontend goes live.

## Set up your own server

On a fresh Ubuntu 26.04 server (1 GB RAM is enough):

```sh
git clone https://github.com/PolarisPyra/Cozynet && cd Cozynet
./setup.sh
```

Run it directly on the VPS, or from your PC against a fresh server with `./setup.sh --host <vps-ip> --user root --password <pass>` (or `VPS_PASSWORD=...`). It prompts for your sudo password when needed, asks for the address, passwords, games and your first cabinet, and if you want the website too, for its domain. Press Enter to take the suggestion; passwords and certificates are made for you. It installs everything, turns on the firewall and nightly backups, offers OS & SSH hardening and optional HTTPS title server setup, runs a health check, and prints what to put in your games.

| Then | Run |
|---|---|
| Ship changes (detect, commit, push, sync, deploy, announce) | `./deploy.sh` (or `make deploy`) |
| Interactive operations menu | `./deploy.sh menu` (or `make menu`) |
| Harden a fresh VPS (SSH, ufw, unattended-upgrades, Tailscale) | `./deploy.sh harden` (or `make harden`) |
| Check VPS health, drift, TLS, and ports | `./deploy.sh health` (or `make health`) |
| Sync `/usr/local/sbin/diana-deploy`, units, sudoers, and nginx | `./deploy.sh sync` (or `make sync`) |
| Build and deploy manually from your PC | `./deploy.sh deploy [backend\|frontend\|both]` |
| Publish GitHub release & announce on Discord | `./deploy.sh announce` (`config discord` to set webhook) |
| Manage releases & rollback | `./deploy.sh versions` / `./deploy.sh rollback` |
| Manage systemd services | `./deploy.sh service <status\|restart\|reload\|start\|stop> [name]` |
| Set up or renew HTTPS title server certs | `./deploy.sh config https` (or `make https`) |
| Tail live server logs | `./deploy.sh logs [diana\|cozynet\|nginx\|idac\|...]` |
| Update a self-hosted VPS | `git pull && ./setup.sh --yes` |
| Uninstall (with optional data preservation) | `./deploy.sh uninstall --keep-data` |

More, including the certificates and Windows, is in [docs/deployment.md](docs/deployment.md#quick-setup).

## Development

Needs Go (see `backend/go.mod`), Node 24, pnpm 10 and PostgreSQL.

```sh
git clone https://github.com/PolarisPyra/Cozynet && cd Cozynet
make install        # frontend dependencies
make build          # backend/bin/* and frontend/build
make check          # gofmt, vet, tests, typecheck (and the SQL check if DATABASE_URL is set)
```

Development for each half is described in [backend/README.md](backend/README.md) and
[frontend/README.md](frontend/README.md).

## Deploying

Releases are built and deployed directly from your workstation over SSH with `./deploy.sh`
(backend first when deploying both):

```sh
./deploy.sh                                 # detect changes, commit/push, sync if needed, deploy, announce
./deploy.sh [backend|frontend|both]         # force a specific target (pass --no-announce to skip release post)
./deploy.sh menu                            # interactive operations menu
./deploy.sh config discord                  # save Discord release webhook locally (~/.config/cozynet/, mode 600)
./deploy.sh announce [--dry-run]            # publish GitHub release (YY.M.N) and post link to Discord
make health   # check SSH, drift, systemd, TLS, and game ports
make sync     # sync /usr/local/sbin/diana-deploy, systemd units, sudoers, and nginx configs
make https    # set up or renew HTTPS title server certificates
make logs     # tail live Diana logs (SERVICE=cozynet for web UI)
```

See [docs/deployment.md](docs/deployment.md).

## Licenses

Both halves are under the MIT License ([LICENSE](LICENSE), also in [backend/](backend/LICENSE)
and [frontend/](frontend/LICENSE)). The backend's third-party notices are in
[backend/THIRD_PARTY_NOTICES.md](backend/THIRD_PARTY_NOTICES.md).
