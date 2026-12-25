import { Hono } from "hono"

import { IdacCarsRoutes } from "./cars"
import { IdacCatalogRoutes } from "./catalog"
import { IdacProfileRoutes } from "./profile"
import { IdacSettingsRoutes } from "./settings"
import { IdacTimeTrialsRoutes } from "./timetrials"
import { IdacUserboxRoutes } from "./userbox"

export const AllIdacRoutes = new Hono()
	.route("/profile", IdacProfileRoutes)
	.route("/cars", IdacCarsRoutes)
	.route("/timetrials", IdacTimeTrialsRoutes)
	.route("/catalog", IdacCatalogRoutes)
	.route("/userbox", IdacUserboxRoutes)
	.route("/settings", IdacSettingsRoutes)
