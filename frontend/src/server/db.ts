import "dotenv/config"
import pg from "pg"

/**
 * PostgreSQL access for Cozynet, reading Diana's database.
 *
 * The route handlers were written against mysql2, so this module keeps that
 * calling convention to keep the port reviewable:
 *
 *   const [rows] = await db.execute<Row[]>("SELECT ... WHERE id = ?", [id])
 *   const [res]  = await db.execute<ResultHeader>("UPDATE ...", [...])  // res.affectedRows
 *
 * - `?` placeholders are rewritten to `$1, $2, ...` (outside quotes and comments).
 * - SELECT/WITH queries resolve to the row array; INSERT/UPDATE/DELETE resolve to a
 *   ResultHeader. `insertId` is filled from a `RETURNING id` clause when present.
 * - BIGINT and COUNT(*) come back as numbers (all ids and counts fit in 2^53).
 * - BOOLEAN columns come back as 1/0, which is what the API returned under MySQL
 *   and what the frontend expects. JSON columns come back as unparsed strings.
 */

const { types } = pg
types.setTypeParser(types.builtins.INT8, v => Number(v))
types.setTypeParser(types.builtins.BOOL, v => (v === "t" ? 1 : 0))
// JSON columns were LONGTEXT under MariaDB and reached the handlers as strings; keep that
types.setTypeParser(types.builtins.JSON, v => v)
types.setTypeParser(types.builtins.JSONB, v => v)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>

export interface ResultHeader {
	affectedRows: number
	insertId: number
	rows: Row[]
}

type QueryResult = Row[] | ResultHeader

export interface Executor {
	execute<T extends QueryResult = Row[]>(sql: string, values?: unknown[]): Promise<[T, pg.FieldDef[]]>
}

export interface Connection extends Executor {
	beginTransaction(): Promise<void>
	commit(): Promise<void>
	rollback(): Promise<void>
	release(): void
}

const POSITIONAL_CACHE_MAX = 1000
const positionalCache = new Map<string, string>()

/** Rewrites mysql-style `?` placeholders to `$n`, leaving strings, quoted identifiers and comments alone. */
export function toPositional(sql: string): string {
	const cached = positionalCache.get(sql)
	if (cached !== undefined) return cached

	let out = ""
	let n = 0
	for (let i = 0; i < sql.length; i++) {
		const ch = sql[i]
		if (ch === "'" || ch === '"') {
			const end = findClose(sql, i, ch)
			out += sql.slice(i, end + 1)
			i = end
		} else if (ch === "-" && sql[i + 1] === "-") {
			const end = sql.indexOf("\n", i)
			const stop = end === -1 ? sql.length : end
			out += sql.slice(i, stop)
			i = stop - 1
		} else if (ch === "/" && sql[i + 1] === "*") {
			const end = sql.indexOf("*/", i + 2)
			const stop = end === -1 ? sql.length : end + 2
			out += sql.slice(i, stop)
			i = stop - 1
		} else if (ch === "?") {
			out += "$" + ++n
		} else {
			out += ch
		}
	}

	if (positionalCache.size >= POSITIONAL_CACHE_MAX) {
		positionalCache.delete(positionalCache.keys().next().value!)
	}
	positionalCache.set(sql, out)
	return out
}

function findClose(sql: string, start: number, quote: string): number {
	for (let i = start + 1; i < sql.length; i++) {
		if (sql[i] === quote) {
			if (sql[i + 1] === quote) i++ // doubled quote escape
			else return i
		}
	}
	return sql.length - 1
}

const ROW_COMMANDS = new Set(["SELECT", "SHOW", "VALUES", "EXPLAIN"])

async function run<T extends QueryResult>(
	client: pg.Pool | pg.PoolClient,
	sql: string,
	values: unknown[] = []
): Promise<[T, pg.FieldDef[]]> {
	const result = await client.query(toPositional(sql), values)
	if (ROW_COMMANDS.has(result.command)) {
		return [result.rows as T, result.fields]
	}
	const header: ResultHeader = {
		affectedRows: result.rowCount ?? 0,
		insertId: Number(result.rows?.[0]?.id ?? 0),
		rows: result.rows ?? []
	}
	return [header as T, result.fields ?? []]
}

const isProd = process.env.NODE_ENV === "production"

export const pool = new pg.Pool({
	// PG* variables (PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, PGSSLMODE) are read by pg
	// itself; DATABASE_URL takes precedence when set.
	connectionString: process.env.DATABASE_URL || undefined,
	max: Number(process.env.DB_POOL_SIZE) || (isProd ? 20 : 10),
	idleTimeoutMillis: 30_000,
	connectionTimeoutMillis: 5_000,
	application_name: "cozynet"
})

pool.on("error", err => {
	// An idle client lost its connection; pg drops it from the pool. Log and carry on.
	console.error("postgres pool error:", err.message)
})

export const db = {
	execute<T extends QueryResult = Row[]>(sql: string, values?: unknown[]) {
		return run<T>(pool, sql, values)
	},
	async getConnection(): Promise<Connection> {
		const client = await pool.connect()
		return {
			execute: <T extends QueryResult = Row[]>(sql: string, values?: unknown[]) => run<T>(client, sql, values),
			beginTransaction: async () => void (await client.query("BEGIN")),
			commit: async () => void (await client.query("COMMIT")),
			rollback: async () => void (await client.query("ROLLBACK")),
			release: () => client.release()
		}
	}
}

export type ExecutablePool = typeof db
export type ExecutableConnection = Connection

export default db
