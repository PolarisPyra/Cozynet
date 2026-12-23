import React, { useRef, useState } from "react"

import { Turnstile, TurnstileInstance } from "@marsidev/react-turnstile"
import { ArrowLeftIcon } from "@phosphor-icons/react"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { turnstile } from "@/app/shared/utils/constants"

export const LoginContent = () => {
	const { login, isLoading } = useAuth()
	const [canSubmit, setCanSubmit] = useState(!turnstile)
	const [turnstileToken, setTurnstileToken] = useState("")
	const refTurnstile = useRef<TurnstileInstance>(null)

	const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
		e.preventDefault()
		// Read the DOM values: password managers can fill fields without React seeing a change event
		const formData = new FormData(e.currentTarget)
		const username = String(formData.get("username") ?? "").trim()
		const password = String(formData.get("password") ?? "")

		try {
			if (turnstile && !turnstileToken) {
				throw new Error("Turnstile verification is required")
			}

			await login(username, password, turnstileToken || undefined)
		} catch (error: unknown) {
			const errorMessage = error instanceof Error ? error.message : "An unexpected error occurred"
			toast.error(errorMessage)
		} finally {
			if (turnstile) {
				refTurnstile.current?.reset()
				setTurnstileToken("")
				setCanSubmit(false)
			}
		}
	}

	return (
		<div className="bg-surface-container-low w-full max-w-md rounded-[32px] p-7 sm:p-9">
			<div className="relative mb-8 text-center">
				<Button asChild variant="ghost" size="icon" className="absolute -top-1 -left-2">
					<Link to="/" aria-label="Back">
						<ArrowLeftIcon className="size-5" />
					</Link>
				</Button>
				<h1 className="m3-headline-small text-on-surface px-10">Sign in to Cozynet</h1>
				<p className="text-on-surface-variant mt-2 text-sm text-balance">
					Enter your credentials to access your arcade profile.
				</p>
			</div>

			<form className="space-y-4" onSubmit={handleSubmit}>
				<div className="space-y-1.5">
					<Label htmlFor="username" className="text-on-surface-variant text-xs font-semibold">
						Username
					</Label>
					<Input
						type="text"
						id="username"
						name="username"
						placeholder="Enter your username"
						autoComplete="username"
						required
						readOnly={isLoading}
					/>
				</div>

				<div className="space-y-1.5">
					<Label htmlFor="password" className="text-on-surface-variant text-xs font-semibold">
						Password
					</Label>
					<Input
						type="password"
						id="password"
						name="password"
						placeholder="••••••••"
						autoComplete="current-password"
						required
						readOnly={isLoading}
					/>
				</div>

				{turnstile && (
					<div className="min-h-[65px] pt-1">
						<Turnstile
							id="turnstile-1"
							ref={refTurnstile}
							siteKey={turnstile}
							options={{ size: "flexible" }}
							onSuccess={token => {
								setTurnstileToken(token)
								setCanSubmit(true)
							}}
							onExpire={() => {
								setTurnstileToken("")
								setCanSubmit(false)
							}}
							onError={() => {
								setTurnstileToken("")
								setCanSubmit(false)
							}}
						/>
					</div>
				)}

				<div className="pt-2">
					<Button
						type="submit"
						size="lg"
						disabled={!canSubmit || isLoading}
						className="w-full"
					>
						{isLoading ? <Spinner size={18} color="currentColor" /> : "Sign in"}
					</Button>
				</div>
			</form>

			<p className="text-on-surface-variant mt-7 text-center text-sm">
				Need an account?{" "}
				<Link to="/signup" className="text-primary font-semibold hover:underline">
					Create one with an access code
				</Link>
			</p>
		</div>
	)
}
