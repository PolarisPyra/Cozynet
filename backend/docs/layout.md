# Source layout

    diana/
    ├── cmd/
    │   ├── diana/              server (index.py): main app, standalone billing and allnet apps, aimedb
    │   │   └── titles.go       blank imports that link the title packages in
    │   ├── diana-read/         static data importer (read.py); titles.go links the readers in
    │   └── diana-db/           migrate / rollback / version / list / import-mysql
    ├── config/example/         core, chuni, ongeki, mai2, cardmaker, idac, popn yaml (same keys as Python)
    ├── data/cm/MU3/            static gacha CSVs used by the Card Maker reader
    ├── deploy/                 systemd unit, nginx site, postgresql.conf for a small VPS,
    │                           nightly pg_dump timer (backup/), logrotate config,
    │                           sync-config.sh (copy game yaml from the Python server)
    ├── docs/
    │   ├── layout.md           this file
    │   ├── idac.md             Initial D: versions, what 3.41 adds, what is unverified
    │   └── porting.md          conventions used while porting from Python
    ├── internal/
    │   ├── config/             yaml loading; typed accessors for core.yaml
    │   ├── logging/            Python-style log lines to console and logs/<name>.log
    │   ├── db/                 pgx pool, metadata-driven Insert/Upsert/Update, migrations
    │   │   ├── migrations/     00001_core … 00019_diana_version_catalog (embedded SQL)
    │   │   ├── tables_gen.go   column metadata generated from the Python SQLAlchemy tables
    │   │   ├── tables_extra.go extra Diana/Cozynet table metadata (RBAC, policies, version catalog)
    │   │   └── table.go, write.go, migrate.go
    │   ├── jsonx/              ordered JSON object (Python dict), Python-compatible number,
    │   │                       datetime and json.dumps formatting
    │   ├── httpx/, router/     request helpers, body/decompression size limits, the route table
    │   ├── deps/               shared server dependencies
    │   ├── title/              title registry: servlets, game codes, readers
    │   ├── store/              core tables: user, card, arcade, machine, owner, event_log,
    │   │                       RBAC/version permissions, DB version catalog & ROM resolver
    │   ├── allnet/             PowerOn, DownloadOrder, LoaderStateRecorder, DFI codec, billing
    │   ├── aimedb/             aimedb TCP server
    │   ├── mucha/              mucha board auth / update check
    │   ├── chimedb/            chimedb
    │   ├── eamuse/             e-amusement servlet, dispatch, core services (services,
    │   │   │                   cardmng, facility, pcbtracker, eacoin, package, ...)
    │   │   └── eaapi/          kbinxml/XML codec, RC4, LZ77, card id conversion
    │   ├── unity/              Unity asset bundle reader (port of the UnityPy 1.23 parts the
    │   │                       readers use): bundles, serialized files, type trees,
    │   │                       Texture2D decoding, Sprite rendering
    │   ├── imgcodec/           lossless WebP encoder, BC1–BC7 decoders matching Pillow
    │   ├── server/             wires the routes together (app.py)
    │   └── titles/
    │       ├── chuni/          servlet, one file per version family, handlers
    │       │   ├── chuniconst/ constants
    │       │   ├── chunidb/    CHUNITHM tables (profile, score, item, static, client, cozynet)
    │       │   └── chuniread/  static data reader incl. DDS/WebP image conversion
    │       ├── ongeki/         servlet, handlers, tables, reader
    │       ├── mai2/           servlet, handlers, tables, reader, endpoint encryption
    │       ├── cm/             Card Maker servlet and reader
    │       ├── idac/           Initial D THE ARCADE: Season 2 handlers, the 3.41 layer
    │       │                   (season6.go, team.go, data/schema_v341.txt), reader
    │       └── popn/           pop'n music handlers (Usaneko–High☆Cheers!!), tables, reader
    ├── tools/
    │   ├── difftest/           Python-vs-Go differential tester, scenarios and seed data
    │   ├── unitytpk/           generates internal/unity/tpk.json.gz and the LZMA test vectors
    │   ├── unitydump/          Go-vs-UnityPy comparison of decoded objects and images, the
    │   │                       image test vectors, and test bundles for the readers
    │   └── schemagen/          Python scripts that generated the DDL and tables_gen.go
    ├── Makefile
    └── go.mod

## How a request flows

1. `cmd/diana` loads `config/`, opens the pgx pool and builds `server.App`.
2. Each title package registers itself in `init()` with `title.Register`; the
   blank imports in `cmd/diana/titles.go` pull them in.
3. `internal/server` adds the core routes in the same order as Python's `app.py`,
   then each title's routes.
4. A title servlet decodes the request (zlib JSON, encrypted endpoints for
   maimai DX), picks the version class and calls the handler.
5. Handlers read and write through their title's data package, which uses the
   generic `db` helpers and the column metadata in `tables_gen.go`.

## Data layer

Rows are `db.Row` (a `*jsonx.Obj`, an ordered map) rather than generated structs,
because the Python code passes dicts straight from requests into SQLAlchemy and
back. `db.Upsert` is the equivalent of MySQL `INSERT … ON DUPLICATE KEY UPDATE`
(`ON CONFLICT` on the table's unique key), and `db.Coerce` converts values to
each column's type the way SQLAlchemy did.

The schema is one migration per title, so a database only needs the titles
it serves, and `diana-db import-mysql` can copy a Python install table by table.
