import { Hono } from "hono"

import { requireNoRestriction } from "@/server/utils/restrictions"

import { IdacCarsRoutes } from "./cars"
import { IdacCatalogRoutes } from "./catalog"
import { IdacProfileRoutes } from "./profile"
import { IdacSettingsRoutes } from "./settings"
import { IdacTimeTrialsRoutes } from "./timetrials"
import { IdacUserboxRoutes } from "./userbox"

export const AllIdacRoutes = new Hono()
	.use("*", requireNoRestriction("game", "idac"))
	.route("/profile", IdacProfileRoutes)
	.route("/cars", IdacCarsRoutes)
	.route("/timetrials", IdacTimeTrialsRoutes)
	.route("/catalog", IdacCatalogRoutes)
	.route("/userbox", IdacUserboxRoutes)
	.route("/settings", IdacSettingsRoutes)
