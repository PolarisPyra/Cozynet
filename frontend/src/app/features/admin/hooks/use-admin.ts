import { useMemo } from "react"

import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { UserRole } from "@/app/shared/types"
import { type DianaCapability, hasAnyAdminCapability } from "@/app/shared/utils/rbac"

export const useUserCapabilities = (): Set<DianaCapability> => {
	const { user } = useAuth()
	return useMemo(() => new Set((user?.capabilities ?? []) as DianaCapability[]), [user?.capabilities])
}

export const useHasCapability = (capability: DianaCapability): boolean => {
	const { user } = useAuth()
	if (!user) return false
	if (Array.isArray(user.capabilities)) {
		return user.capabilities.includes(capability)
	}
	return user.permissions === UserRole.Admin
}

export const useHasAnyCapability = (capabilities: readonly DianaCapability[]): boolean => {
	const { user } = useAuth()
	if (!user) return false
	if (Array.isArray(user.capabilities)) {
		return capabilities.some(cap => user.capabilities?.includes(cap))
	}
	return user.permissions === UserRole.Admin
}

/**
 * Returns true if the user can access any section of the Admin panel.
 * Preview-only users have versions.preview but not admin panel capabilities.
 */
export const useIsAdmin = (): boolean => {
	const { user } = useAuth()
	if (!user) return false
	if (Array.isArray(user.capabilities)) {
		return hasAnyAdminCapability(user.capabilities)
	}
	return user.permissions === UserRole.Admin
}
