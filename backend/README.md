# Diana

[![CI](https://github.com/PolarisPyra/Cozynet/actions/workflows/ci.yml/badge.svg)](https://github.com/PolarisPyra/Cozynet/actions/workflows/ci.yml)

Diana is an arcade network server for SEGA ALL.Net games and Konami's pop'n music, written in Go with a PostgreSQL
database. It is a port of the Python server [ARTEMiS](https://gitea.tendokyu.moe/Hay1tsme/artemis):
the same routes, the same responses and the same database contents, so an existing ARTEMiS
install can move over with its data. It runs as one static binary instead of a Python
environment.

## What it covers

| Area | Game codes | Package |
| --- | --- | --- |
| ALL.Net (PowerOn, DownloadOrder, LoaderStateRecorder), billing, mucha, aimedb, chimedb | | `internal/allnet`, `internal/mucha`, `internal/aimedb`, `internal/chimedb` |
| CHUNITHM (versions 0–20, CHUNITHM through MATE) | SDBT, SDHD, SDGS | `internal/titles/chuni` |
| O.N.G.E.K.I. | SDDT | `internal/titles/ongeki` |
| maimai / maimai DX (up to CiRCLE) | SDEZ, SDEY, SDDZ, SDDK, SDCQ, SDBM, SBZF, SBXL, SDGA | `internal/titles/mai2` |
| Card Maker | SDED | `internal/titles/cm` |
| Initial D THE ARCADE (Season 2, and 2.00–3.41 in the 3.41 format) | SDGT | `internal/titles/idac` |
| e-amusement (services, cardmng, facility, pcbtracker, eacoin, …) | | `internal/eamuse`, `internal/eamuse/eaapi` |
| pop'n music (Usaneko through High☆Cheers!!) | M39 | `internal/titles/popn` |

Also included:

- `diana-read`, the static data importer (Python's `read.py`), including the image
  extraction for CHUNITHM, O.N.G.E.K.I. and maimai DX.
- `diana-db`, which applies the schema and copies an existing ARTEMiS MySQL/MariaDB
  database into PostgreSQL.
- Deployment files for a small VPS: a systemd unit, nightly backups, logrotate and
  PostgreSQL settings.

Not ported: SAO and the other titles, the web frontend (Cozynet is the website here), memcached
and alembic. The `/` route always answers the "Service OK" page.

## Building

Go 1.27 or newer. The binaries are statically linked.

    make build        # bin/diana, bin/diana-read, bin/diana-db, bin/difftest
    make vet

For a Linux server from another machine: `CGO_ENABLED=0 GOOS=linux GOARCH=amd64 make build`.

## Configuration

Copy `config/example` to `config` and edit `config/core.yaml`. The files have the same
layout as the Python server's, so existing `chuni.yaml`, `ongeki.yaml`, `mai2.yaml`,
`cardmaker.yaml`, `idac.yaml` and `popn.yaml` files work, except that a `read.asset_hmac_key` in one of them
moves to `cdn.asset_hmac_key` in `core.yaml`, one key for every game. In `core.yaml`, the `database` section
is different:

    database:
      host: "localhost"
      username: "aime"
      password: "aime"
      name: "aime"
      port: 5432
      protocol: "postgres"
      ssl_enabled: False
      ssl_mode: ""          # passed to pgx; empty = require if ssl_enabled else disable
      max_connections: 8    # pgx pool size

Every value can also be set with an environment variable `CFG_<file>_<section>_<key>`,
for example `CFG_core_database_password`. The billing signing key and certificate paths
(`billing.signing_key`, `billing.ssl_cert`) are read relative to the working directory,
as in Python.

## Database

    createdb -O aime aime
    bin/diana-db -c config migrate          # apply the embedded migrations
    bin/diana-db -c config version          # print the schema version

The schema lives in `internal/db/migrations/*.sql`; `diana-db rollback <version>` undoes
migrations above a version.

### Moving from ARTEMiS (MySQL/MariaDB)

    bin/diana-db -c config import-mysql 'user:pass@tcp(host:3306)/aime'

This copies every table Diana knows about, in foreign-key order and in one transaction,
then resets the id sequences. It refuses to write into tables that already have rows
unless you pass `--truncate`. Tables of titles that are not ported are skipped, and
columns missing from the PostgreSQL schema are dropped with a warning.

## Running

    bin/diana -c config            # -p/--port overrides server.port

### Importing static data

Same flags as Python's `read.py`:

    bin/diana-read --config config --game SDHD --version 15 --binfolder /path/to/A000 --optfolder /path/to/option
    bin/diana-read --config config --game SDED --version 1 --binfolder data/cm
    bin/diana-read --config config --game M39 --version 29 --binfolder /path/to/popn.mdb
    bin/diana-read --config config --game SDDT --version 9 --binfolder /path/to/package --optfolder /path/to/option
    bin/diana-read --config config --game SDGT --version 5 --binfolder /path/to/InitialD_Game
    bin/diana-read --config config --game SDGT --version 1 --optfolder /path/to/idac_profile.json --extra <access code>

For Initial D, `--binfolder` stores the `TimeReleaseData*.bin` files found below the folder, which say when
cars, courses and events open. `--extra 340` names the version of the file without one in its name (default 341).
With `--version 5` it also reads the names and pictures of cars, parts, courses, avatar items, titles, music and so on
from the game's pak files into the `cozynet_static_idac_*` tables for the website.
`--optfolder` imports a player's profile in ARTEMiS' JSON format. See `docs/idac.md`.

For O.N.G.E.K.I., `--version 8` is Re:Fresh (1.50) and `--version 9` Re:Fresh Act.2 (1.60). `--binfolder` is the folder
with `mu3_Data` in it. The nameplate pictures are packed (transparency, brightness and colour in separate channels);
the importer unpacks them, which Python didn't.

`data/cm/MU3` holds the two CSV files the Card Maker reader needs for O.N.G.E.K.I. gachas.

Without `--config`, diana-read uses `./config` when it holds a `core.yaml` (a server
install or this repository) and otherwise the per-user config folder:
`$XDG_CONFIG_HOME/diana` (normally `~/.config/diana`), `%AppData%\diana` on Windows, or
`~/Library/Application Support/diana` on macOS. With the per-user config, the extracted
images (`titles/`) and `logs/` go to the per-user data folder: `$XDG_DATA_HOME/diana`
(normally `~/.local/share/diana`), `%LocalAppData%\diana` on Windows, or the same macOS
folder. `--workdir` picks a different folder for them.

Like `read.py`, it writes to the database in `core.yaml`. To import from your own machine into
a server's database, use the username and password from the server's `core.yaml` and set
`database.ssh_host` to the server's ssh name (aliases and keys from `~/.ssh/config` work):

    database:
      ssh_host: "myserver"

diana-read then opens an ssh tunnel for the import by itself and closes it at the end. The tunnel
replaces the host and port in `core.yaml`. `--ssh <host>` does the same for one import, and
`--ssh-db` is the database address as seen from the server (default `127.0.0.1:5432`). The ssh
server must allow forwarding to it, for example in `/etc/ssh/sshd_config.d/`:

    Match User <you>
        AllowTcpForwarding local
        PermitOpen 127.0.0.1:5432

For games with images it must have `cdn.asset_hmac_key`: that one key hashes
the image names of every game, and the importer stops without it. Make it once with
`openssl rand -hex 32` and keep it. With another key the names no longer match earlier
imports. `--assets-to <dest>` copies the extracted `titles/` folder into `dest` with rsync
after a successful import.

    bin/diana-read --game SDHD --version 21 \
      --binfolder "/path/to/App/data" --optfolder "/path/to/options"

To upload the extracted images to a CDN after the import, fill in the `cdn:` section of
`core.yaml` (host, username, password, and the game's line in `paths`) and set
`enable: True`. The images go to `<path>/<folder>/<hash>.webp`. Cozynet reads them from
`<CDN_URL>/<game>/assets`, where `<game>` is `chunithm`, `ongeki`, `maimai` or `idac`, so the
paths must end like that (`mai2: "/myzone/client/maimai/assets"`).

For `*.bunnycdn.com` hosts, `diana-read` automatically uses Bunny's Storage HTTP/2 API with
SHA-256 upload checksums (multiplexed over one connection); for other hosts it falls back to
FTP/FTPS (override with `cdn.protocol: "bunny"` or `"ftp"`). It lists each remote folder once
and skips files that already match remotely (size on FTP, size and SHA-256 on Bunny HTTP),
re-uploading any missing, truncated, or re-encoded files, 16 at a time. Flags:
`--no-cdn` skips the upload, `--cdn-dry-run` shows what would be uploaded or pruned without
changing anything, `--cdn-force` re-uploads every local image even when it already matches,
`--cdn-only` uploads the images already in `titles/` without importing (only `--game` is
needed), `--verify` checks that every image referenced in the database for `--game` exists on
the CDN and flags missing or orphaned files, and `--prune` (with `--verify`) deletes orphaned
files not referenced by any version in the database. `DIANA_FTP_DEBUG=1` prints the FTP
dialogue, with the password masked.

    bin/diana-read --game SDHD --cdn-only --cdn-dry-run
    bin/diana-read --game SDHD --verify
    bin/diana-read --game SDHD --verify --prune --cdn-dry-run

In a terminal, the import and the upload each show one progress bar with the time taken and
the time left. Only warnings are printed above it; the details are in `logs/reader.log`.

An import can be run again at any time, for example after adding an option folder. It only
writes rows that are new or different and only makes pictures that are not in `titles/` yet.
To make a game's pictures again, delete its folder in `titles/`.

Like the Python reader, the importer extracts the games' images to `titles/<game>/img/`
under the working directory and records their file names in the static tables:

- CHUNITHM: the images its tables reference (jackets, stages, characters, nameplates, avatar parts,
  map icons and so on), converted from DDS. The version logos, trophy plates, clear badges and the
  bare avatar are cut out of the game's interface textures (`data/surfboard` next to `A000`), as the
  game's own scene files describe them, and listed in `cozynet_static_chuni_interface`.
- O.N.G.E.K.I.: jackets, cards and user plates, read from the Texture2D objects of the
  `ui_jacket*`, `ui_card*` and `ui_userplate*` Unity asset bundles in `assets` and
  `StreamingAssets/assets`. The logo of the version and the badges of a score are sprites in `mu3_Data/*.assets`,
  listed in `cozynet_static_ongeki_interface`.
- maimai DX: characters, frames, icons, jackets and plates, rendered from the Sprite
  objects in `AssetBundleImages`.
- Initial D THE ARCADE: everything its tables name (cars, courses, avatar items, titles and so on), read from the
  textures in the game's pak files.

The Unity reader (`internal/unity`) is a port of the parts of UnityPy 1.23 the importers
need. It decodes uncompressed textures and BC1–BC7; a texture in another format (ETC,
ASTC, PVRTC, crunched) is logged and skipped. File names are hashed the same
way as in Python, but with one key for all games (`cdn.asset_hmac_key` in `core.yaml`).

## Deploying

`deploy/` has what a small VPS needs. The systemd unit expects the binaries in
`/opt/diana/bin`, the config in `/opt/diana/config` and a `diana` system user:

    useradd --system --home /opt/diana --shell /usr/sbin/nologin diana
    install -d -o root -g diana -m 750 /opt/diana/config /opt/diana/cert
    install -d -o diana -g diana /opt/diana/logs
    cp deploy/systemd/diana.service /etc/systemd/system/
    systemctl daemon-reload && systemctl enable --now diana

`deploy/postgres/postgresql.conf` has PostgreSQL settings for a 1–2 GB VPS and
`deploy/nginx/diana.conf` is an optional reverse proxy.

Backups and logs:

    # backups: pg_dump at 04:30 every night, kept 14 days, checked with pg_restore --list
    install -d -o postgres -g postgres -m 700 /var/backups/diana
    install -D -m 600 deploy/backup/backup.env.example /etc/diana/backup.env   # then edit
    cp deploy/backup/diana-backup.{service,timer} /etc/systemd/system/
    systemctl daemon-reload && systemctl enable --now diana-backup.timer
    systemctl start diana-backup.service      # run one now and check /var/backups/diana

    # logs: daily or at 50 MB, 14 kept, compressed
    cp deploy/logrotate/diana /etc/logrotate.d/diana

The backup service runs `/opt/diana/deploy/backup/diana-backup.sh` as the `postgres`
user; change the path in the unit if the repository lives elsewhere. Set
`BACKUP_REMOTE` in `backup.env` to also copy each dump off the server with rsync.
To restore:

    pg_restore --clean --if-exists -d aime /var/backups/diana/aime-<stamp>.dump

The logrotate config uses `copytruncate` because the server keeps its log files open
and does not reopen them, and `su diana diana` to match the systemd unit's user.

`deploy/sync-config.sh` copies the game configs (chuni, ongeki, mai2, cardmaker yaml)
from a Python server to Diana over ssh. Run it from a machine that can reach both; it
backs up the old files to `/opt/diana/config-backups/<stamp>/` and never copies
`core.yaml`. The hosts and paths are environment variables (see `--help`).

    SRC=old DST=vps deploy/sync-config.sh --dry-run    # which files differ; nothing installed
    SRC=old DST=vps deploy/sync-config.sh --restart    # install and restart diana

## Tests

    make test DIANA_TEST_PG="host=127.0.0.1 port=5432 user=postgres dbname=diana_test sslmode=disable"

Without `DIANA_TEST_PG` the database tests are skipped. With it, each package migrates
the database itself, so an empty database is enough. Packages run one at a time
(`-p 1`) because several of them truncate the same tables. CI runs the whole suite
against PostgreSQL on every push.

The image extraction tests need Unity files and are skipped by default:

- `UNITY_TEST_DIRS`: folders of any Unity game's asset files, separated by `:`. Every
  texture and sprite in them is decoded.
- `UNITY_READER_FIXTURES`: a folder made by `tools/unitydump/make_reader_fixtures.py`
  for the maimai DX and O.N.G.E.K.I. extraction tests. With `UNITY_READER_OUT` set they
  keep their output there for comparison with the Python reader.

`tools/difftest` replays game sessions against a Python ARTEMiS server and Diana side by
side and compares the responses and the resulting database rows; see
[tools/difftest/README.md](tools/difftest/README.md).

## Differences from ARTEMiS

The goal is the same responses and the same database contents as the Python server.
Known, deliberate differences:

- Compressed responses (zlib, DFI) use Go's deflate, so the bytes differ from Python's
  while the decompressed content is identical.
- Billing with a play count above the play limit grows the limit in steps of 1024;
  the Python code loops forever there.
- Where Python crashed on a missing or invalid value (for example a malformed
  config entry), Diana logs an error and skips it or returns HTTP 500.
- `event_log.details` is stored as a JSON string holding `json.dumps(details)`,
  exactly like Python, so imported and new rows look the same.
- The Card Maker CSV reader accepts files with a UTF-8 byte-order mark.
- CHUNITHM and Initial D pictures are lossless WebP; O.N.G.E.K.I. and maimai pictures are quality 85, as Pillow
  wrote all of them (O.N.G.E.K.I.'s badges and logos are lossless). The decoded pixels before encoding are identical to UnityPy's and Pillow's.
  The importer goes on past an image it cannot decode or a bad asset id, with a warning,
  where Python stopped, and it records an image path only after the image was decoded.
  O.N.G.E.K.I. bundles are read in name order (Python used directory order).
- Request bodies over 4 MiB get 413 (`httpx.MaxBody`; nginx's `client_max_body_size`
  matches), and a compressed request that inflates past 8 MiB is treated as a failed
  decompression (`httpx.MaxInflated`). Python had no limits. Real requests are well
  under both.
- HTTP connections time out: 30 s to send the headers, 60 s for the whole request,
  120 s to write the response, 120 s idle between keep-alive requests
  (`internal/server/http.go`). An aimedb connection that sends nothing for 10 minutes is
  closed, and a reply that cannot be written in 30 s drops the connection.
- The default `server.name` is `Diana`. The values ARTEMiS sends to games and never
  shows to players (PowerOn's default arcade name, maimai's bearer token) are unchanged.

## Contributing

[docs/layout.md](docs/layout.md) explains the source tree and how a request flows through
it; [docs/porting.md](docs/porting.md) has the conventions used to port the Python code.
Before sending a change, run `gofmt -l .`, `go vet ./...` and the tests with a database.

## Credits and license

Diana is a port of [ARTEMiS](https://gitea.tendokyu.moe/Hay1tsme/artemis) by Hay1tsme and
its contributors, and follows its behaviour closely. ARTEMiS is under the WTFPL, which allows
relicensing; Diana is released under the MIT License, see [LICENSE](LICENSE). The Unity reader and image decoders are ports of parts of
UnityPy and Pillow, whose licenses are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This project is not affiliated with SEGA. It contains no game data; you need your own
copies of the games to import their static data.
