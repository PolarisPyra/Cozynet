import { Hono } from "hono"

import { rethrowWithMessage } from "@/server/utils/error"
import { getVersionCatalog } from "@/server/utils/version-catalog"

const VersionCatalogRoutes = new Hono().get("/", async c => {
	try {
		const catalog = await getVersionCatalog()
		return c.json(catalog)
	} catch (error) {
		throw rethrowWithMessage("Failed to load version catalog", error)
	}
})

export { VersionCatalogRoutes }
