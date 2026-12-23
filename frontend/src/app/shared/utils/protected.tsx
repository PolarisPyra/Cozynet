import { Navigate, Outlet } from "react-router-dom"

import { PageLoader } from "@/app/shared/components/common/page-loader"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"

/**
 * ProtectedRoute component that verifies authentication before rendering protected content.
 * Verification is handled automatically by React Query via useVerifySession in AuthProvider.
 */
export const ProtectedRoute = () => {
	const { user, isLoading } = useAuth()

	// Show loading state while checking authentication
	if (isLoading) {
		return <PageLoader fullScreen />
	}

	// Redirect to home if not authenticated
	return user ? <Outlet /> : <Navigate to="/" replace />
}
