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
	const [username, setUsername] = useState("")
	const [password, setPassword] = useState("")
	const [canSubmit, setCanSubmit] = useState(!turnstile)
	const [turnstileToken, setTurnstileToken] = useState("")
	const refTurnstile = useRef<TurnstileInstance>(null)

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault()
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
			<div className="mb-7">
				<Button asChild variant="tonal" size="sm" className="mb-5">
					<Link to="/">
						<ArrowLeftIcon className="size-4" />
						Back
					</Link>
				</Button>
				<h1 className="m3-headline-small text-on-surface">Sign in to Cozynet</h1>
				<p className="text-on-surface-variant mt-2 text-sm">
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
						placeholder="Enter your username"
						autoComplete="username"
						value={username}
						onChange={e => setUsername(e.target.value)}
						disabled={isLoading}
					/>
				</div>

				<div className="space-y-1.5">
					<Label htmlFor="password" className="text-on-surface-variant text-xs font-semibold">
						Password
					</Label>
					<Input
						type="password"
						id="password"
						placeholder="••••••••"
						autoComplete="current-password"
						value={password}
						onChange={e => setPassword(e.target.value)}
						disabled={isLoading}
					/>
				</div>

				{turnstile && (
					<div className="pt-1">
						<Turnstile
							id="turnstile-1"
							ref={refTurnstile}
							siteKey={turnstile}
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
						disabled={!canSubmit || !username.trim() || !password.trim() || isLoading}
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
