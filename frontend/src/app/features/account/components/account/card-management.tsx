import { useState } from "react"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { CreditCardIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import { Pagination } from "@/app/shared/components/common/pagination"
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
import { Card, CardContent, CardHeader, CardTitle } from "@/app/shared/components/ui/card"
import { Input } from "@/app/shared/components/ui/input"
import { Label } from "@/app/shared/components/ui/label"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportGrid } from "@/app/shared/hooks/use-viewport-layout"
import { EmptyState } from "@/app/shared/pages/layout/layout"
import { api, cn } from "@/app/shared/utils"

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

	const { containerRef, pageSize, gridStyle } = useViewportGrid({
		minWidth: 280,
		minHeight: 112,
		gap: 12,
		minCols: 1,
		maxCols: 2,
		minRows: 2,
		maxRows: 6,
		fallback: 6
	})

	const { page, setPage, totalPages, paged } = usePagination(displayCards, pageSize)

	return (
		<>
			<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_clamp(21rem,23vw,28rem)]">
				<Card className="flex min-h-0 flex-col rounded-[28px]">
					<CardHeader className="shrink-0">
						<CardTitle>e-amusement Cards</CardTitle>
					</CardHeader>
					<CardContent className="flex min-h-0 flex-1 flex-col gap-3">
						<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
							{cardsQuery.isLoading ? (
								<div className="text-on-surface-variant flex flex-1 items-center justify-center gap-3 py-6 text-sm">
									<Spinner size={20} />
									<span>Loading cards...</span>
								</div>
							) : displayCards.length === 0 ? (
								<EmptyState
									icon={<CreditCardIcon className="h-5 w-5" />}
									title="No e-amusement cards bound"
									description="Add an E004 access code on the right before using it to create a game profile."
									className="bg-surface-container flex-1 py-10"
								/>
							) : (
								<div
									style={gridStyle}
									className={cn("grid min-h-0 flex-1 gap-3", !gridStyle && "sm:grid-cols-2")}
								>
									{paged.map(card => {
										const blocked = card.is_locked || card.is_banned
										return (
											<div
												key={`${card.card_type}-${card.id}`}
												className="bg-surface-container flex h-full min-h-0 flex-col justify-between gap-3 rounded-[22px] p-4"
											>
												<div className="flex items-center justify-between gap-2">
													<span className="font-display text-on-surface text-sm font-bold">
														{card.is_primary ? "Primary Pass" : "e-amusement Pass"}
													</span>
													<Badge variant={blocked ? "destructive" : "tertiary"}>
														{card.is_banned ? "Banned" : card.is_locked ? "Locked" : "Active"}
													</Badge>
												</div>
												<div className="flex items-center justify-between gap-3">
													<div className="min-w-0">
														<p className="text-on-surface-variant text-[11px] font-semibold">Access Code</p>
														<code className="text-on-surface font-mono text-xs tracking-wider">
															{formatCardNumber(card.access_code)}
														</code>
													</div>
													<Button
														variant="tonal"
														size="sm"
														className="bg-error-container text-on-error-container hover:bg-error-container/85 shrink-0"
														disabled={unbindMutation.isPending}
														onClick={() => setCardToRemove(card)}
													>
														<TrashIcon className="size-4" />
														Remove
													</Button>
												</div>
											</div>
										)
									})}
								</div>
							)}
						</div>

						<div className="shrink-0">
							<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
						</div>
					</CardContent>
				</Card>

				<Card className="flex shrink-0 flex-col justify-between rounded-[28px] lg:self-start">
					<CardHeader>
						<CardTitle>Bind New Card</CardTitle>
					</CardHeader>
					<CardContent className="space-y-4">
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
									className="font-mono"
								/>
							</div>
							<Button type="submit" disabled={!canSubmit} aria-label="Add card" className="w-full">
								{bindMutation.isPending ? <Spinner size={16} color="currentColor" /> : <PlusIcon className="size-[18px]" />}
								Add Card
							</Button>
						</form>

						<div className="bg-surface-container text-on-surface-variant space-y-2 rounded-[20px] p-4 text-xs leading-relaxed">
							<p className="font-display text-on-surface text-xs font-bold">Before adding a card</p>
							<ul className="list-disc space-y-1 pl-4">
								<li>Add the card here before creating a new game account.</li>
								<li>Cards already bound to another account cannot be claimed.</li>
								<li>Removing a card keeps your game profiles and scores intact.</li>
							</ul>
						</div>
					</CardContent>
				</Card>
			</div>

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
