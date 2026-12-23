import { ChangeEvent, FormEvent, useRef, useState } from "react"

import { Turnstile, TurnstileInstance } from "@marsidev/react-turnstile"
import { ArrowLeftIcon } from "@phosphor-icons/react"
import { Link } from "react-router-dom"
import { toast } from "sonner"
import { z } from "zod"

import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { signupSchema } from "@/app/shared/types/validation/auth"
import { turnstile } from "@/app/shared/utils/constants"

type FormData = z.infer<typeof signupSchema>
type FormErrors = Partial<Record<keyof FormData, string[]>>

export function SignUpContent() {
	const { signup, isLoading } = useAuth()
	const [formData, setFormData] = useState<FormData>({
		username: "",
		password: "",
		accessCode: ""
	})
	const [errors, setErrors] = useState<FormErrors>({})
	const [canSubmit, setCanSubmit] = useState(!turnstile)
	const [turnstileToken, setTurnstileToken] = useState("")
	const refTurnstile = useRef<TurnstileInstance>(null)

	const validateForm = (data: FormData): FormErrors => {
		try {
			signupSchema.parse(data)
			return {}
		} catch (error) {
			if (error instanceof z.ZodError) {
				return error.flatten().fieldErrors
			}
			return {}
		}
	}

	const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
		e.preventDefault()

		const newErrors = validateForm(formData)
		setErrors(newErrors)

		if (Object.keys(newErrors).length === 0) {
			try {
				if (turnstile && !turnstileToken) {
					throw new Error("Turnstile verification is required")
				}

				const validated = signupSchema.parse(formData)
				await signup(validated.username, validated.password, validated.accessCode, turnstileToken || undefined)
				toast.success("Account created successfully!")
			} catch (err) {
				const errorMessage = err instanceof Error ? err.message : "An unexpected error occurred"
				toast.error(errorMessage)
			} finally {
				if (turnstile) {
					refTurnstile.current?.reset()
					setTurnstileToken("")
					setCanSubmit(false)
				}
			}
		}
	}

	const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
		const { name, value } = e.target
		const updatedFormData = { ...formData, [name]: value }
		setFormData(updatedFormData)
		setErrors(validateForm(updatedFormData))
	}

	return (
		<div className="bg-surface-container-low w-full max-w-md rounded-[32px] p-7 sm:p-9">
			<div className="relative mb-8 text-center">
				<Button asChild variant="ghost" size="icon" className="absolute -top-1 -left-2">
					<Link to="/" aria-label="Back">
						<ArrowLeftIcon className="size-5" />
					</Link>
				</Button>
				<h1 className="m3-headline-small text-on-surface px-10">Create your account</h1>
				<p className="text-on-surface-variant mt-2 text-sm text-balance">
					Register using your card access code to link your arcade data.
				</p>
			</div>

			<form className="space-y-4" onSubmit={handleSubmit}>
				<div className="space-y-1.5">
					<Label htmlFor="username" className="text-on-surface-variant text-xs font-semibold">
						Username
					</Label>
					<Input
						type="text"
						name="username"
						id="username"
						placeholder="Choose a username"
						autoComplete="username"
						value={formData.username}
						onChange={handleChange}
						aria-invalid={Boolean(errors.username?.length)}
						disabled={isLoading}
					/>
					{errors.username && errors.username.length > 0 && (
						<p className="text-error text-xs font-medium">{errors.username[0]}</p>
					)}
				</div>

				<div className="space-y-1.5">
					<Label htmlFor="password" className="text-on-surface-variant text-xs font-semibold">
						Password
					</Label>
					<Input
						type="password"
						name="password"
						id="password"
						placeholder="••••••••"
						autoComplete="new-password"
						value={formData.password}
						onChange={handleChange}
						aria-invalid={Boolean(errors.password?.length)}
						disabled={isLoading}
					/>
					{errors.password && errors.password.length > 0 && (
						<p className="text-error text-xs font-medium">{errors.password[0]}</p>
					)}
				</div>

				<div className="space-y-1.5">
					<Label htmlFor="accessCode" className="text-on-surface-variant text-xs font-semibold">
						Access Code
					</Label>
					<Input
						type="text"
						name="accessCode"
						id="accessCode"
						placeholder="20-digit card access code"
						className="font-mono tabular-nums"
						value={formData.accessCode}
						onChange={handleChange}
						aria-invalid={Boolean(errors.accessCode?.length)}
						disabled={isLoading}
					/>
					{errors.accessCode && errors.accessCode.length > 0 && (
						<p className="text-error text-xs font-medium">{errors.accessCode[0]}</p>
					)}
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
						disabled={
							!canSubmit ||
							isLoading ||
							!formData.username.trim() ||
							!formData.password.trim() ||
							!formData.accessCode.trim()
						}
						className="w-full"
					>
						{isLoading ? (
							<>
								<Spinner size={18} color="currentColor" />
								<span>Creating account...</span>
							</>
						) : (
							"Create account"
						)}
					</Button>
				</div>
			</form>

			<p className="text-on-surface-variant mt-7 text-center text-sm">
				Already have an account?{" "}
				<Link to="/login" className="text-primary font-semibold hover:underline">
					Sign in
				</Link>
			</p>
		</div>
	)
}
