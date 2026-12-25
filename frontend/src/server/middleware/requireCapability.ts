import type { MiddlewareHandler } from "hono"
import { HTTPException } from "hono/http-exception"

import type { DianaCapability } from "@/app/shared/utils/rbac"

export const requireCapability = (capability: DianaCapability): MiddlewareHandler => {
	return async (c, next) => {
		if (!c.auth || !c.auth.hasCapability(capability)) {
			throw new HTTPException(403, { message: "Forbidden" })
		}
		await next()
	}
}

export const requireAnyCapability = (capabilities: readonly DianaCapability[]): MiddlewareHandler => {
	return async (c, next) => {
		if (!c.auth || !capabilities.some(cap => c.auth.hasCapability(cap))) {
			throw new HTTPException(403, { message: "Forbidden" })
		}
		await next()
	}
}
