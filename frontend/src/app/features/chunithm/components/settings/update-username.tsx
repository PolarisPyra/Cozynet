import React, { useState } from "react"

import { toast } from "sonner"

import { useUpdateName } from "@/app/features/chunithm/hooks/use-update-name"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"

/**
 * Converts half-width ASCII characters to full-width characters
 * Used for Chunithm usernames which require full-width characters
 */
const toFullWidth = (input: string): string => {
	return input.replace(/[\u0020-\u007E]/g, char => {
		return String.fromCharCode(char.charCodeAt(0) + 0xfee0)
	})
}

const UpdateUsernameBox = () => {
	const [userName, setUserName] = useState("")
	const { mutate: updateUsername, isPending } = useUpdateName()

	const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const value = e.target.value
		const fullWidthValue = toFullWidth(value).substring(0, 8)
		setUserName(fullWidthValue)
	}

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault()
		if (!userName.trim()) {
			toast.error("Username cannot be empty")
			return
		}
		updateUsername(
			{ userName },
			{
				onSuccess: () => {
					toast.success("Username updated!")
					setUserName("")
				},
				onError: () => toast.error("Failed to update username.")
			}
		)
	}

	return (
		<form onSubmit={handleSubmit} className="space-y-1.5">
			<div className="flex items-center justify-between gap-2">
				<Label htmlFor="chunithm-username" className="text-on-surface-variant text-xs font-semibold">
					In-game Name
				</Label>
				<span className="text-on-surface-variant/80 font-mono text-[11px]">{userName.length}/8 全角</span>
			</div>
			<div className="flex items-center gap-2">
				<Input
					id="chunithm-username"
					type="text"
					value={userName}
					onChange={handleInputChange}
					placeholder="Full-width name"
					required
					maxLength={8}
					className="h-9 rounded-[12px] px-3 text-xs"
				/>
				<Button type="submit" size="sm" disabled={isPending || !userName.trim()} className="h-9 w-[74px] shrink-0 px-0">
					{isPending ? "Saving..." : "Save"}
				</Button>
			</div>
		</form>
	)
}

export default UpdateUsernameBox
