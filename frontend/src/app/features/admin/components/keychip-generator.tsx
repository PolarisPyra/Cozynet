import { useState, useTransition } from "react"

import { useQueryClient } from "@tanstack/react-query"
import { ShuffleIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import Spinner from "@/app/shared/components/common/spinner"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { api } from "@/app/shared/utils"

const gameOptions = [
	{ value: "aime", label: "Sega (Aime card)" },
	{ value: "SDEW", label: "SDEW (Namco PCB)" }
] as const

type GameType = (typeof gameOptions)[number]["value"]

export const KeychipGenerator = function () {
	const queryClient = useQueryClient()
	const [isPending, startTransition] = useTransition()
	const [formData, setFormData] = useState({
		arcade_nickname: "",
		name: "",
		game: "aime" as GameType,
		namcopcbid: "",
		aimecard: ""
	})

	const showNamcoPcbId = formData.game === "SDEW"
	const hasSerialId = showNamcoPcbId ? !!formData.namcopcbid : !!formData.aimecard

	const updateKeychipForm = function (e: React.ChangeEvent<HTMLInputElement>) {
		const { name, value } = e.target
		let normalized = value
		if (name === "aimecard" || name === "namcopcbid") {
			const filtered = value.toUpperCase().replace(/[^A-Z0-9-]/g, "")
			let result = ""
			let nonDashCount = 0
			for (const c of filtered) {
				if (c === "-") result += c
				else if (nonDashCount < 15) {
					result += c
					nonDashCount++
				}
			}
			normalized = result
		}
		setFormData(prev => ({
			...prev,
			[name]: normalized
		}))
	}

	const handleGameChange = function (value: GameType) {
		setFormData(data => ({
			...data,
			game: value,
			namcopcbid: "",
			aimecard: ""
		}))
	}

	const randomInt = (max: number) => {
		const limit = Math.floor(0x100000000 / max) * max
		const buf = new Uint32Array(1)
		let value: number
		do {
			crypto.getRandomValues(buf)
			value = buf[0]
		} while (value >= limit)
		return value % max
	}

	const generateRandomSerial = function () {
		const uniqueSet = new Set<string>()
		while (uniqueSet.size < 4) {
			uniqueSet.add(randomInt(10).toString())
		}
		const uniqueNumbers = Array.from(uniqueSet).join("")
		const randomNumbers = 1000 + randomInt(9000)
		const randomSerial = `A69E-01A${uniqueNumbers}${randomNumbers}`

		setFormData(data => ({
			...data,
			[showNamcoPcbId ? "namcopcbid" : "aimecard"]: randomSerial
		}))
	}

	const handleSubmit = function (e: { preventDefault: () => void }) {
		e.preventDefault()

		startTransition(async () => {
			try {
				const payload = {
					...formData,
					aimecard: formData.aimecard.replace(/-/g, ""),
					namcopcbid: formData.namcopcbid.replace(/-/g, "")
				}
				const response = await api.admin.keychip.generate.$post({
					json: payload
				})

				if (!response.ok) {
					const errorMessage =
						response.status === 403
							? "You don't have permission to generate keychips"
							: `Failed to generate keychip: ${response.status}`
					toast.error(errorMessage)
					return
				}

				toast.success("Keychip generated successfully")
				queryClient.invalidateQueries({ queryKey: ["admin", "users"] })
				setFormData(data => ({
					...data,
					arcade_nickname: "",
					name: ""
				}))
			} catch (error) {
				console.error("Error generating keychip:", error)
				toast.error("An unexpected error occurred")
			}
		})
	}

	return (
		<form onSubmit={handleSubmit} className="space-y-4">
			<div className="space-y-1.5">
				<Label htmlFor="arcade_nickname" className="text-on-surface-variant text-xs font-medium">
					Arcade nickname
				</Label>
				<Input
					id="arcade_nickname"
					type="text"
					name="arcade_nickname"
					placeholder="Enter arcade nickname"
					value={formData.arcade_nickname}
					onChange={updateKeychipForm}
					required
				/>
			</div>

			<div className="space-y-1.5">
				<Label htmlFor="name" className="text-on-surface-variant text-xs font-medium">
					Arcade name
				</Label>
				<Input
					id="name"
					type="text"
					name="name"
					placeholder="Enter arcade name"
					value={formData.name}
					onChange={updateKeychipForm}
					required
				/>
			</div>

			<div className="space-y-1.5">
				<Label htmlFor="game-type-trigger" className="text-on-surface-variant text-xs font-medium">
					Game type
				</Label>
				<Select value={formData.game} onValueChange={v => handleGameChange(v as GameType)}>
					<SelectTrigger id="game-type-trigger" className="w-full">
						<SelectValue placeholder="Select game type" />
					</SelectTrigger>
					<SelectContent>
						{gameOptions.map(option => (
							<SelectItem key={option.value} value={option.value}>
								{option.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>

			<div className="space-y-1.5">
				<Label htmlFor="keychip-id" className="text-on-surface-variant text-xs font-medium">
					{showNamcoPcbId ? "Namco PCBID" : "Keychip ID"}
				</Label>
				<div className="flex gap-2">
					<Input
						id="keychip-id"
						type="text"
						placeholder={showNamcoPcbId ? "Enter Namco PCBID" : "A69E-01A..."}
						name={showNamcoPcbId ? "namcopcbid" : "aimecard"}
						value={showNamcoPcbId ? formData.namcopcbid : formData.aimecard}
						onChange={updateKeychipForm}
						className="font-mono"
						required
					/>
					<Button
						variant="tonal"
						type="button"
						onClick={generateRandomSerial}
						disabled={isPending}
						className="shrink-0"
					>
						<ShuffleIcon className="size-4" />
						Random
					</Button>
				</div>
			</div>

			<Button type="submit" disabled={isPending || !hasSerialId} className="w-full" aria-busy={isPending}>
				{isPending && <Spinner size={16} />}
				{isPending ? "Generating..." : "Add Keychip"}
			</Button>
		</form>
	)
}
