import { Hono } from "hono"

import { requireNoRestriction } from "@/server/utils/restrictions"

import { MaimaiDXStaticMusic } from "./music"
import { MaimaiDXProfileRoutes } from "./profile"
import { UserRatingFramesRoutes } from "./rating"
import { MaimaiDXSettings } from "./settings"

export const AllMaimaiDXRoutes = new Hono()
	.use("*", requireNoRestriction("game", "maimaidx"))
	.route("static", MaimaiDXStaticMusic)
	.route("profile", MaimaiDXProfileRoutes)
	.route("rating", UserRatingFramesRoutes)
	.route("cozynet", MaimaiDXSettings)
