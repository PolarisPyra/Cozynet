import { useState } from "react"

import { CreditCardIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import Spinner from "@/app/shared/components/common/spinner"
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle
} from "@/app/shared/components/ui/alert-dialog"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { EmptyState } from "@/app/shared/pages/layout/layout"
import { api } from "@/app/shared/utils"

type UserCard = {
	id: number
	access_code: string
	idm: string | null
	is_locked: boolean
	is_banned: boolean
	card_type: "allnet" | "eamuse"
	is_primary: boolean
}

const formatCardNumber = (value: string) => value.replace(/(.{4})/g, "$1 ").trim()

const getErrorMessage = async (response: Response, fallback: string) => {
	const body = (await response.json().catch(() => ({}))) as { message?: string; error?: string }
	return body.message || body.error || fallback
}

export function CardManagement() {
	const [eamuseAccessCode, setEamuseAccessCode] = useState("")
	const [cardToRemove, setCardToRemove] = useState<UserCard | null>(null)
	const queryClient = useQueryClient()

	const cardsQuery = useQuery({
		queryKey: ["users", "cards"],
		queryFn: async () => {
			const response = await api.users.cards.$get()
			if (!response.ok) throw new Error(await getErrorMessage(response, "Failed to load cards"))
			return (await response.json()).cards as UserCard[]
		}
	})

	const bindMutation = useMutation({
		mutationFn: async (eamuseValue: string) => {
			const response = await api.users.cards.bind.$post({
				json: { eamuseAccessCode: eamuseValue }
			})
			if (!response.ok) throw new Error(await getErrorMessage(response, "Failed to add card"))
		},
		onSuccess: async () => {
			setEamuseAccessCode("")
			await queryClient.invalidateQueries({ queryKey: ["users", "cards"] })
			toast.success("Card added to your account")
		},
		onError: error => toast.error(error.message)
	})

	const unbindMutation = useMutation({
		mutationFn: async (eamuseValue: string) => {
			const response = await api.users.cards.unbind.$post({
				json: { eamuseAccessCode: eamuseValue }
			})
			if (!response.ok) throw new Error(await getErrorMessage(response, "Failed to remove card"))
		},
		onSuccess: async () => {
			setCardToRemove(null)
			await queryClient.invalidateQueries({ queryKey: ["users", "cards"] })
			toast.success("Card removed from your account")
		},
		onError: error => toast.error(error.message)
	})

	const cards = cardsQuery.data ?? []
	const displayCards = cards.filter(card => card.card_type === "eamuse")
	const canSubmit = /^E004[0-9A-Fa-f]{12}$/.test(eamuseAccessCode.trim()) && !bindMutation.isPending

	return (
		<>
			<section className="bg-surface-container-low flex shrink-0 flex-col gap-3 rounded-[24px] p-5">
				<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
					e-amusement Cards
				</div>
				{cardsQuery.isLoading ? (
					<div className="text-on-surface-variant flex items-center justify-center gap-3 py-6 text-sm">
						<Spinner size={20} />
						<span>Loading cards...</span>
					</div>
				) : displayCards.length === 0 ? (
					<EmptyState
						icon={<CreditCardIcon className="h-5 w-5" />}
						title="No e-amusement cards bound"
						description="Add an E004 access code below before using it to create a game profile."
						className="bg-surface-container py-10"
					/>
				) : (
					<div className="flex flex-col gap-2.5">
						{displayCards.map(card => {
							const blocked = card.is_locked || card.is_banned
							return (
								<div
									key={card.id}
									className="bg-surface-container flex items-center justify-between gap-3 rounded-[16px] px-4 py-3"
								>
									<div className="min-w-0 space-y-1">
										<div className="flex items-center gap-2">
											<span className="font-display text-on-surface text-sm font-semibold">
												{card.is_primary ? "Primary Pass" : "e-amusement Pass"}
											</span>
											<Badge variant={blocked ? "destructive" : "tertiary"}>
												{card.is_banned ? "Banned" : card.is_locked ? "Locked" : "Active"}
											</Badge>
										</div>
										<code className="text-on-surface-variant block font-mono text-xs tracking-wider">
											{formatCardNumber(card.access_code)}
										</code>
									</div>
									<Button
										variant="tonal"
										size="sm"
										className="bg-error-container text-on-error-container hover:bg-error-container/85 h-8 shrink-0 px-3 text-xs"
										disabled={unbindMutation.isPending}
										onClick={() => setCardToRemove(card)}
									>
										<TrashIcon className="size-4" />
										<span className="max-sm:sr-only">Remove</span>
									</Button>
								</div>
							)
						})}
					</div>
				)}
			</section>

			<section className="bg-surface-container-low flex shrink-0 flex-col gap-3 rounded-[24px] p-5">
				<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
					Bind New Card
				</div>
				<form
					className="space-y-3.5"
					onSubmit={event => {
						event.preventDefault()
						if (canSubmit) bindMutation.mutate(eamuseAccessCode.trim())
					}}
				>
					<div className="space-y-1.5">
						<Label htmlFor="account-eamuse-code" className="text-on-surface-variant text-xs font-semibold">
							e-amusement Code (starts with E004)
						</Label>
						<Input
							id="account-eamuse-code"
							value={eamuseAccessCode}
							onChange={event => setEamuseAccessCode(event.target.value.toUpperCase())}
							placeholder="E0040123456789AB"
							maxLength={16}
							className="h-9 rounded-[12px] font-mono text-xs"
						/>
					</div>
					<div className="flex justify-end pt-1">
						<Button type="submit" size="sm" disabled={!canSubmit} className="h-9 px-4">
							{bindMutation.isPending ? <Spinner size={14} color="currentColor" /> : <PlusIcon className="size-4" />}
							Add Card
						</Button>
					</div>
				</form>

				<div className="bg-surface-container text-on-surface-variant space-y-2 rounded-[16px] p-4 text-xs leading-relaxed">
					<p className="font-display text-on-surface text-xs font-bold">Before adding a card</p>
					<ul className="list-disc space-y-1 pl-4">
						<li>Add the card here before creating a new game account.</li>
						<li>Cards already bound to another account cannot be claimed.</li>
						<li>Removing a card keeps your game profiles and scores intact.</li>
					</ul>
				</div>
			</section>

			<AlertDialog open={!!cardToRemove} onOpenChange={open => !open && setCardToRemove(null)}>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Remove e-amusement card?</AlertDialogTitle>
						<AlertDialogDescription>
							This unlinks{" "}
							<code className="text-on-surface font-mono text-xs">
								{cardToRemove ? formatCardNumber(cardToRemove.access_code) : ""}
							</code>{" "}
							from your account. Your game profiles and scores will remain intact.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={unbindMutation.isPending}>Cancel</AlertDialogCancel>
						<AlertDialogAction
							className="bg-error text-on-error hover:bg-error/90"
							disabled={unbindMutation.isPending}
							onClick={() => cardToRemove && unbindMutation.mutate(cardToRemove.access_code)}
						>
							{unbindMutation.isPending ? "Removing..." : "Remove Card"}
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>
		</>
	)
}
