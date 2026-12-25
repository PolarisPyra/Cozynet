/**
 * Static SQL check: finds every db/conn.execute(...) call in src/server, and asks
 * PostgreSQL to PREPARE each query (parse, resolve every table and column, type-check)
 * without running it. Run it against a database with Diana's current schema:
 *
 *   DATABASE_URL=postgres://... pnpm check:sql
 *
 * Dynamic SQL (template literals with ${...}) is checked with a stand-in for each
 * interpolation; see SUBSTITUTIONS. Exit code 1 when any query fails.
 */
import fs from "node:fs"
import path from "node:path"
import pg from "pg"
import ts from "typescript"

import { toPositional } from "../src/server/db"

const ROOT = path.resolve(import.meta.dirname, "../src/server")

// Stand-ins for interpolated SQL fragments, keyed by the expression's source text.
// Anything with "?" in it (placeholder lists) becomes a single "?".
const SUBSTITUTIONS: Record<string, string> = {
	table: "chuni_profile_data",
	tableName: "chuni_profile_data",
	setFields: '"userName" = ?',
	equipColumn: '"trophyId"',
	additionalWhere: "",
	"DaphnisUserOptionKey.UnlockAllSongs": "unlock_all_songs",
	"DaphnisUserOptionKey.MaxTickets": "max_tickets",
	"DaphnisUserOptionKey.ChunithmVersion": "chunithm_version",
	"DaphnisUserOptionKey.OngekiVersion": "ongeki_version",
	"DaphnisUserOptionKey.MaimaiDXVersion": "maimaidx_version",
	"DaphnisUserOptionKey.IdacVersion": "idac_version",
	placeholders: "?",
	"versionKeys.map(key => `'${key}'`).join(\",\")": "'chunithm_version'",
	"locked !== null ? `AND (cii.\"user\" IS ${locked ? \"NULL\" : \"NOT NULL\"})` : \"\"": 'AND (cii."user" IS NULL)'
}

// Per-file overrides, keyed by "<path under src/server>|<expression>"
const FILE_SUBSTITUTIONS: Record<string, string> = {
	"routes/common/users.ts|table": "aime_card",
	"routes/titles/chunithm/score-exporter.ts|valuePlaceholders": "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
	"routes/titles/chunithm/score-exporter.ts|bestValuePlaceholders": "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
	"routes/titles/ongeki/score-exporter.ts|valuePlaceholders": "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
	"routes/titles/ongeki/score-exporter.ts|bestValuePlaceholders": "(?, ?, ?, ?, ?, ?, 0, 0, ?, 0, 0, ?, ?, ?, false, ?, false, ?, ?)"
}

// Queries expected to fail, matched against the start of the "<file>:<line>" location.
const KNOWN_FAILURES: string[] = []

interface Query {
	where: string
	sql: string
	dynamic: boolean
}

function collect(): Query[] {
	const files: string[] = []
	const walk = (d: string) => {
		for (const e of fs.readdirSync(d, { withFileTypes: true })) {
			const p = path.join(d, e.name)
			if (e.isDirectory()) walk(p)
			else if (/\.tsx?$/.test(p)) files.push(p)
		}
	}
	walk(ROOT)

	const out: Query[] = []
	for (const f of files) {
		const sf = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true)
		// const query = `...` declarations, so execute(query, ...) can be resolved
		const locals = new Map<string, ts.Expression>()
		const visit = (n: ts.Node) => {
			if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) locals.set(n.name.text, n.initializer)
			if (
				ts.isCallExpression(n) &&
				ts.isPropertyAccessExpression(n.expression) &&
				n.expression.name.text === "execute" &&
				n.arguments[0]
			) {
				let a: ts.Expression = n.arguments[0]
				if (ts.isIdentifier(a) && locals.has(a.text)) a = locals.get(a.text)!
				const where = path.relative(ROOT, f) + ":" + (sf.getLineAndCharacterOfPosition(n.getStart()).line + 1)
				if (ts.isNoSubstitutionTemplateLiteral(a) || ts.isStringLiteral(a)) {
					out.push({ where, sql: a.text, dynamic: false })
				} else if (ts.isTemplateExpression(a)) {
					let sql = a.head.text
					for (const span of a.templateSpans) {
						const expr = span.expression.getText()
						const rel = path.relative(ROOT, f)
						sql += FILE_SUBSTITUTIONS[`${rel}|${expr}`] ?? (expr.includes('"?"') ? "?" : (SUBSTITUTIONS[expr] ?? `/*${expr}*/`))
						sql += span.literal.text
					}
					out.push({ where, sql, dynamic: true })
				} else {
					out.push({ where, sql: "", dynamic: true })
				}
			}
			ts.forEachChild(n, visit)
		}
		visit(sf)
	}
	return out
}

async function main() {
	const queries = collect()
	const client = new pg.Client({ connectionString: process.env.DATABASE_URL })
	await client.connect()
	let failed = 0
	let known = 0
	let unresolved = 0
	for (const [i, q] of queries.entries()) {
		if (!q.sql) {
			unresolved++
			console.log(`SKIP  ${q.where}  (SQL built outside the call; not resolvable statically)`)
			continue
		}
		try {
			await client.query(`PREPARE check_${i} AS ${toPositional(q.sql)}`)
			await client.query(`DEALLOCATE check_${i}`)
		} catch (err) {
			const isKnown = KNOWN_FAILURES.some(prefix => q.where.startsWith(prefix))
			if (isKnown) known++
			else failed++
			const e = err as Error & { position?: string }
			let ctx = ""
			if (e.position) {
				const text = toPositional(q.sql)
				const pos = Number(e.position) - 1
				ctx = " near: " + text.slice(Math.max(0, pos - 40), pos + 40).replace(/\s+/g, " ")
			}
			console.log(`${isKnown ? "KNOWN" : "FAIL "} ${q.where}${q.dynamic ? " (dynamic)" : ""}  ${e.message}${ctx}`)
		}
	}
	await client.end()
	console.log(`\n${queries.length} queries, ${failed} failed, ${known} known failures, ${unresolved} not resolvable`)
	process.exit(failed ? 1 : 0)
}

main().catch(err => {
	console.error(err)
	process.exit(2)
})
