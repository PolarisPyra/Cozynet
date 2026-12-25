# Cozynet

[![CI](https://github.com/PolarisPyra/Cozynet/actions/workflows/ci.yml/badge.svg)](https://github.com/PolarisPyra/Cozynet/actions/workflows/ci.yml)

An arcade network server for SEGA ALL.Net games and its web UI, in one repo.

| Folder | What | Stack |
|---|---|---|
| [`backend/`](backend/) | Diana, the game server: a Go/PostgreSQL port of ARTEMiS, plus `diana-db` (migrations, MySQL import) and `diana-read` (static data import) | Go, PostgreSQL |
| [`frontend/`](frontend/) | Cozynet, the web UI: a React SPA and the Hono API it talks to, reading the backend's database | TypeScript, React, Vite, Hono, Node |
| [`docs/`](docs/) | [deployment.md](docs/deployment.md) (fresh VPS setup) and [ci-cd.md](docs/ci-cd.md) (GitHub Actions) | |
| [`scripts/`](scripts/) | `install.sh` sets up a server, `add-cabinet.sh`, `make-admin.sh` and `setup-game.sh` do the rest; `setup-server.sh` and `setup-ci.sh` turn on deploys from GitHub (`make setup`) | bash |

The database schema, including the frontend's `cozynet_*` tables, lives in
`backend/internal/db/migrations`. Adding a game version usually touches both halves; keeping
them in one repo means one commit, one CI run and one deploy, with the migrations applied
before the new frontend goes live.

## Set up your own server

On a fresh Ubuntu 26.04 server (1 GB RAM is enough):

```sh
git clone https://github.com/PolarisPyra/Cozynet && cd Cozynet
sudo scripts/install.sh
```

It asks for the address, passwords, games and your first cabinet, and if you want the website too, for its
domain. Press Enter to take the suggestion; passwords and certificates are made for you. It then installs
everything, turns on the firewall and nightly backups, and prints what to put in your games.

| Then | Run |
|---|---|
| Point a game at the server (on a Linux gaming PC) | `scripts/setup-game.sh /path/to/game` |
| Add another cabinet | `sudo scripts/add-cabinet.sh` |
| Make a website account an admin | `sudo scripts/make-admin.sh <username>` |
| Update | `git pull && sudo scripts/install.sh --yes` |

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

The repo uses trunk-based development: every push to `main` automatically runs CI checks,
deploys whatever changed since the last release tag (backend first), and cuts a GitHub release.
Operational helpers from the PC (need `gh`):

```sh
make watch                        # live progress bar for the latest CI run
make rollback TARGET=frontend     # back to the previous release
make status                       # what's live on the server
```

See [docs/ci-cd.md](docs/ci-cd.md) and [docs/deployment.md](docs/deployment.md).

## Licenses

Both halves are under the MIT License ([LICENSE](LICENSE), also in [backend/](backend/LICENSE)
and [frontend/](frontend/LICENSE)). The backend's third-party notices are in
[backend/THIRD_PARTY_NOTICES.md](backend/THIRD_PARTY_NOTICES.md).
