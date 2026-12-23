import { useState } from "react"

import { zodResolver } from "@hookform/resolvers/zod"
import { CheckIcon, PencilSimpleIcon, XIcon } from "@phosphor-icons/react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"
import { z } from "zod"

import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Form, FormControl, FormField, FormItem, FormMessage } from "@/app/shared/components/ui/form"
import { Input } from "@/app/shared/components/ui/input"
import { useUpdateUsername } from "@/app/shared/hooks/users"

const usernameSchema = z.object({
	username: z.string().min(1, "Username cannot be empty").max(50, "Username is too long")
})

type UsernameFormValues = z.infer<typeof usernameSchema>

export function ChangeUsername({ username }: { username: string }) {
	const [editing, setEditing] = useState(false)
	const { mutate, isPending } = useUpdateUsername()

	const form = useForm<UsernameFormValues>({
		resolver: zodResolver(usernameSchema),
		defaultValues: { username }
	})

	const onSubmit = (values: UsernameFormValues) => {
		if (values.username === username) return setEditing(false)
		mutate(
			{ username: values.username },
			{
				onSuccess: data => {
					form.reset({ username: data.username })
					setEditing(false)
					toast.success("Username updated")
				},
				onError: (err: Error) => toast.error(err.message || "Update failed")
			}
		)
	}

	const cancel = () => {
		form.reset({ username })
		setEditing(false)
	}

	if (!editing) {
		return (
			<div className="bg-surface-container flex items-center justify-between gap-3 rounded-[16px] px-4 py-3">
				<span className="font-display text-on-surface text-sm font-semibold">{username}</span>
				<Button size="sm" variant="tonal" onClick={() => setEditing(true)} className="h-8 px-3 text-xs">
					<PencilSimpleIcon className="size-4" />
					Edit
				</Button>
			</div>
		)
	}

	return (
		<Form {...form}>
			<form onSubmit={form.handleSubmit(onSubmit)} className="bg-surface-container flex flex-wrap items-center gap-2.5 rounded-[16px] px-4 py-2.5">
				<FormField
					control={form.control}
					name="username"
					render={({ field }) => (
						<FormItem className="min-w-0 flex-1">
							<FormControl>
								<Input
									{...field}
									onKeyDown={e => e.key === "Escape" && cancel()}
									disabled={isPending}
									maxLength={50}
									autoFocus
									className="h-9 rounded-[12px] text-xs"
								/>
							</FormControl>
							<FormMessage />
						</FormItem>
					)}
				/>
				<div className="flex items-center gap-2">
					<Button size="sm" type="submit" disabled={isPending} aria-label="Save username" className="h-8 px-3 text-xs">
						{isPending ? <Spinner size={14} color="currentColor" /> : <CheckIcon weight="bold" className="size-4" />}
						Save
					</Button>
					<Button size="sm" variant="tonal" type="button" onClick={cancel} disabled={isPending} aria-label="Cancel" className="h-8 px-3 text-xs">
						<XIcon className="size-4" />
						Cancel
					</Button>
				</div>
			</form>
		</Form>
	)
}
