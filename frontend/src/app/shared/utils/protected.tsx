import { Navigate, Outlet } from "react-router-dom"

import Spinner from "@/app/shared/components/common/spinner"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"

/**
 * ProtectedRoute component that verifies authentication before rendering protected content.
 * Verification is handled automatically by React Query via useVerifySession in AuthProvider.
 */
export const ProtectedRoute = () => {
	const { user, isLoading } = useAuth()

	// Show loading state while checking authentication
	if (isLoading) {
		return (
			<div className="bg-surface flex min-h-screen items-center justify-center">
				<Spinner size={48} />
			</div>
		)
	}

	// Redirect to home if not authenticated
	return user ? <Outlet /> : <Navigate to="/" replace />
}
