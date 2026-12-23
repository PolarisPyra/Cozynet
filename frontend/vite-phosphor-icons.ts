import { readdirSync, readFileSync } from "fs"
import path from "path"
import type { Plugin } from "vite"

const PACKAGE = "@phosphor-icons/react"
const IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*["']@phosphor-icons\/react["'];?/g

const modulePath = (name: string) =>
	name === "IconContext" ? `${PACKAGE}/dist/lib/context` : `${PACKAGE}/dist/csr/${name.replace(/Icon$/, "")}`

/** Names in an import list, without the type-only ones: "XIcon, type Icon, Y as Z" -> ["XIcon", "Y as Z"] */
const parseSpecifiers = (list: string) =>
	list
		.split(",")
		.map(specifier => specifier.trim())
		.filter(specifier => specifier && !specifier.startsWith("type "))

const importedName = (specifier: string) => specifier.split(/\s+as\s+/)[0]

function findUsedModules(srcDir: string): string[] {
	const modules = new Set<string>()
	for (const entry of readdirSync(srcDir, { recursive: true, encoding: "utf8" })) {
		if (!/\.tsx?$/.test(entry)) continue
		for (const [, list] of readFileSync(path.join(srcDir, entry), "utf8").matchAll(IMPORT_RE)) {
			for (const specifier of parseSpecifiers(list)) modules.add(modulePath(importedName(specifier)))
		}
	}
	return [...modules].sort()
}

/**
 * Dev server only. Importing from "@phosphor-icons/react" makes Vite serve every icon in the package
 * as one 18 MB file on each page load, so point each import at that icon's own file instead.
 * Production builds already drop the unused icons.
 */
export function phosphorIcons(srcDir: string): Plugin {
	return {
		name: "phosphor-icons-dev",
		apply: "serve",
		enforce: "pre",
		config: () => ({ optimizeDeps: { include: findUsedModules(srcDir) } }),
		transform(code, id) {
			if (id.includes("/node_modules/") || !/\.tsx?(?:\?|$)/.test(id) || !code.includes(PACKAGE)) return
			const next = code.replace(IMPORT_RE, (statement: string, list: string) => {
				const imports = parseSpecifiers(list).map(
					specifier => `import { ${specifier} } from "${modulePath(importedName(specifier))}"`
				)
				// Keep the line count, so stack traces still point at the right lines
				return imports.join("; ") + ";" + "\n".repeat(statement.split("\n").length - 1)
			})
			return next === code ? undefined : { code: next, map: null }
		}
	}
}
