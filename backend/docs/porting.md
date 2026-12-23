# Porting conventions (Python ARTEMiS -> Go)

Source: the Python ARTEMiS code. Target: this module (github.com/PolarisPyra/Cozynet/backend).
The goal is behaviour parity: same routes, same request decoding, same response JSON
(same keys, same key order, same value types), same database effects.

## Working setup

- The Python source to compare against is an ARTEMiS checkout with its virtualenv;
  run its Python with `-I` when it reads game files.
- Tests need a scratch PostgreSQL database (never a production one):
  `createdb diana_test`, then `DIANA_TEST_PG="host=127.0.0.1 port=5432 user=postgres dbname=diana_test sslmode=disable" make test`.
  Each package migrates the database itself.
- The modules in `go.mod` are pgx v5, yaml.v3, golang-jwt/jwt/v5, golang.org/x/crypto,
  google.golang.org/protobuf and go-sql-driver/mysql (for the import only). Prefer the
  standard library over adding new ones.

## Shared packages (read their source; summary here)

- `jsonx.Obj`: ordered map (Python dict). `jsonx.O("k", v, ...)`, `o.Set`, `o.Get`, `o.Has`,
  `o.Del`, `o.Keys`, `o.Clone`, `o.Update`, typed getters `o.Int(k)` (int64), `o.Int32`,
  `o.Str` (Python str()), `o.Float`, `o.Bool` (truthiness), `o.Obj`, `o.List`, `o.Objs`, `o.Time`.
  Free functions: `jsonx.ToInt`, `IntOK`, `ToFloat`, `ToStr`, `Truthy`, `AsObj`, `AsList`, `AsObjs`,
  `List[T]` (to []any), `PyTimeStr` (str(datetime)), `Strftime(t, "%Y-%m-%d %H:%M:%S")`, `Strptime`,
  `ParseTime`, `Underscore`, `StrictUnderscore`, `Camelize`, `Marshal`/`MustMarshal`/`Dumps`,
  `Decode`/`DecodeObj` (keeps key order, numbers as json.Number), `PyFloat`.
  Marshal writes Go float64 like Python floats (1.0), time.Time like str(datetime), no HTML escaping.
  To force a Python float for an integral value use float64; ints stay ints.
- `db.DB`: `All(ctx, sql, args...) []db.Row` (nil on error, empty non-nil on no rows),
  `One(...) db.Row` (nil = None), `Run` (bool), `RunCount` (rows affected, ok), `Scalar`,
  error-returning `Query`, `QueryOne`, `Exec`. `Insert(ctx, table, vals) (id int64, ok bool)`,
  `Upsert(ctx, table, vals, update) (id, ok)` (= insert().values(vals).on_duplicate_key_update(update or vals)),
  `InsertIgnore`, `Update(ctx, table, set, where, args...)` (where uses ? placeholders).
  `db.Q(name)` quotes an identifier, `db.In(start, vals)` builds IN lists, `db.Rebind`.
  `db.Row` is `*jsonx.Obj` keyed by column name, in table column order (like row._asdict()).
  Values: ints are int64, bools bool, TIMESTAMP -> time.Time (time.Local wall clock), JSON
  columns decoded (ordered), floats float64, strings string, NULL nil.
  Write values are coerced per column the way MySQL did ("12" -> 12, "true" -> true,
  "2024-01-01 00:00:00" -> timestamp, anything -> JSON for JSON columns). Unknown keys are
  dropped with a warning (Python would have failed the whole insert).
  Raw SQL is Postgres: use $1.. placeholders; ALWAYS double-quote camelCase and reserved
  identifiers ("userId", "user", "version", "order", "level"...). Quoting every column is fine.
  MySQL-isms to translate: `func.now()` -> now(); `LIMIT a, b` -> LIMIT b OFFSET a;
  `ON DUPLICATE KEY UPDATE` -> db.Upsert; `INSERT IGNORE` -> db.InsertIgnore;
  `func.rand()` -> random(); booleans compare with true/false, not 1/0;
  `func.count` -> count(*) (returns int64); `func.max/min/sum` -> sum() returns numeric
  (decoded as a string/number: wrap with ::bigint).
  Table metadata: `db.T(name)` (`Columns`, `PK`, `Uniques`, `Col(name)`, `HasCol`), useful for the
  common Python pattern `{k: v for k, v in data.items() if k in table.c}`.
- `store.Data` (internal/store): core tables. `Arcade.GetMachine(ctx, serial, id)`,
  `Base.LogEvent(...)`, `Card.GetUserCards(ctx, aimeID)`; the core agent adds the rest
  (same naming rule).
- `config.Tree`: `config.Load("chuni", filepath.Join(cfgDir, "chuni.yaml"))`; getters
  `t.Str(def, path...)`, `t.Int`, `t.Bool`, `t.Map`, `t.List`, `t.Get`, all honouring the
  CFG_<module>_<path> env override like CoreConfig.get_config_field. YAML int keys
  (e.g. version maps) become string keys ("11").
- `config.Core`: core.yaml (`cfg.Server.Hostname()`, `cfg.TitlePort()`, ...).
- `logging.New(logDir, file, display, level)` / `env.Logger(file, display, level)`;
  `Debugf/Infof/Warnf/Errorf`. Use the same file and display names as Python
  (e.g. file "chuni", display "Chunithm").
- `router.R(path, handler, methods...)`: Starlette-like patterns ({x}, {x:int}, {x:str}, {x:path});
  read params with r.PathValue("x") / httpx.PathInt.
- `httpx`: `Raw(w, body)` (= starlette Response(body): status 200, no content type),
  `RawStatus`, `Text`, `JSON`, `Typed`, `Empty`, `Body(r)`, `ClientIP(r)` (= Utils.get_ip_addr).
- `title`: `title.Register(title.Module{Name, GameCodes, IsEnabled, New})` from init();
  a servlet implements `Routes()`, `Setup() error`, `AllnetInfo(code, ver, keychip) (uri, host)`
  (`title.DefaultAllnetInfo` = BaseServlet.get_allnet_info), optionally `MuchaInfo()`.
  `title.Env` has Core, CfgDir, DB, Data. `title.RegisterReader(codes, fn)` for read.py importers,
  `title.GetDataDirectories`. `title.FindHandler(obj, goName)` + `title.HandlerName(pyName)`
  give getattr-style dispatch.

## Naming and signatures

- Go method name = `jsonx.Camelize(python_name)`: `get_profile_data` -> `GetProfileData`,
  `handle_get_user_preview_api_request` -> `HandleGetUserPreviewApiRequest`.
- Every DB method takes `ctx context.Context` first, then the Python parameters in order.
  Python int -> int64 (ids, versions, everything integral), str -> string, bool -> bool,
  float -> float64, Dict -> *jsonx.Obj, List[Dict] -> []*jsonx.Obj, List[int] -> []int64.
  Optional[...] = None parameters whose None changes the query -> pointer (*int64, *string)
  or `any` (nil = None); document it on the method.
- Returns: Optional[Row] -> db.Row; Optional[List[Row]] / List[Row] -> []db.Row;
  Optional[int] (lastrowid) -> (int64, bool); bool -> bool; None -> nothing; Optional[int]
  counts -> (int64, bool).
- Python data classes (ChuniData etc.) become a `Data` struct embedding `*store.Data` with
  one field per sub-store (`Profile`, `Score`, `Item`, `Static`, ...).

## Handlers and version inheritance

- Handler shape: `func (b *ChuniBase) HandleXxxRequest(ctx context.Context, data *jsonx.Obj) any`.
  Return *jsonx.Obj for a dict (key order exactly as Python built it), nil for None.
- Version classes: each Python subclass is a Go struct embedding its parent struct
  (`type ChuniNew struct{ *ChuniBase }` ... ). Dispatch with title.FindHandler on the
  outermost struct so overrides win. Python methods that call `self.other()` where a
  subclass overrides `other` need virtual dispatch: keep a `self` field on the base
  (interface of the overridable methods, set to the outermost value at construction)
  and call through it. `super().handle_x(data)` -> call the embedded parent's method
  explicitly (`n.ChuniBase.HandleX(ctx, data)`).
- Request data: the decoded JSON object (`*jsonx.Obj`, numbers are json.Number). Python
  code that passes `data["x"]` straight into a response must pass the raw value
  (`data.Get("x")`) so a string stays a string. Use typed getters only where Python
  converts (`int(data["x"])`) or where the value goes to SQL.
- Python `dict(row)` / `row._asdict()`: the Row already is an ordered object; Clone it
  before deleting keys if you also keep the original. `row["col"]` -> `row.Get("col")`.
- Datetimes: `datetime.now()` -> time.Now(); strftime -> jsonx.Strftime; anything
  timezone-specific with pytz Asia/Tokyo -> time.LoadLocation("Asia/Tokyo") (import
  _ "time/tzdata" in the package that needs it).
- Keep log messages close to the Python ones.

## Tests

- Each package gets Go tests. DB-backed tests read DIANA_TEST_PG (libpq DSN) and
  skip when it is unset; they must create their own users/rows and not depend on
  other packages' data.
- Prefer end-to-end tests through the servlet's http handler (httptest) with real
  request bodies (zlib-compressed JSON etc.) over unit tests of helpers.
