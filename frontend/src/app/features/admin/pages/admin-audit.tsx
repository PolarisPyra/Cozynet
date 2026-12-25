import { useState } from "react"

import { ClockCounterClockwiseIcon, XIcon } from "@phosphor-icons/react"

import { useAdminAuditLog } from "@/app/features/admin/hooks"
import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import { Badge } from "@/app/shared/components/ui/badge"
import { Button } from "@/app/shared/components/ui/button"
import { Input } from "@/app/shared/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/app/shared/components/ui/select"
import { Skeleton } from "@/app/shared/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { Body, Container } from "@/app/shared/pages/layout/layout"

const PAGE_SIZE = 25

const KNOWN_ACTIONS = [
	"role.assign",
	"role.revoke",
	"capability.set",
	"capability.delete",
	"version_perm.upsert",
	"version_perm.update",
	"version_perm.delete",
	"policy.update",
	"user.update",
	"user.ban",
	"user.unban",
	"user.lock",
	"user.unlock",
	"user.delete",
	"user.prune_inactive",
	"profile.update",
	"arcade.keychip_generate",
	"arcade.owner_reassign",
	"arcade.owner_transfer",
	"machine.serial_update",
	"machine.pcbid_update",
	"machine.pcbid_generate"
]

const formatTimestamp = (value: string) => {
	const parsed = new Date(value)
	if (Number.isNaN(parsed.getTime())) return value
	return parsed.toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		year: "numeric",
		hour: "numeric",
		minute: "2-digit",
		second: "2-digit"
	})
}

const AdminAudit = () => {
	const [page, setPage] = useState(1)
	const [action, setAction] = useState<string>("all")
	const [targetUserInput, setTargetUserInput] = useState("")
	const [actorUserInput, setActorUserInput] = useState("")

	const parsedTarget = /^\d+$/.test(targetUserInput.trim()) ? Number(targetUserInput.trim()) : undefined
	const parsedActor = /^\d+$/.test(actorUserInput.trim()) ? Number(actorUserInput.trim()) : undefined

	const { data, isLoading, error } = useAdminAuditLog({
		limit: PAGE_SIZE,
		offset: (page - 1) * PAGE_SIZE,
		action: action === "all" ? undefined : action,
		targetUserId: parsedTarget,
		actorUserId: parsedActor
	})

	const entries = data?.entries ?? []
	const total = data?.total ?? 0
	const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

	const hasFilters = action !== "all" || targetUserInput.trim() !== "" || actorUserInput.trim() !== ""

	const clearFilters = () => {
		setAction("all")
		setTargetUserInput("")
		setActorUserInput("")
		setPage(1)
	}

	return (
		<Container>
			<Header title="Audit Log" />
			<Body size="wide" className="gap-3.5">
				<div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5">
					<div className="flex flex-wrap items-center gap-2">
						<Select
							value={action}
							onValueChange={value => {
								setAction(value)
								setPage(1)
							}}
						>
							<SelectTrigger size="sm" className="h-9 w-[220px] rounded-full text-xs">
								<SelectValue placeholder="All actions" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">All actions</SelectItem>
								{KNOWN_ACTIONS.map(act => (
									<SelectItem key={act} value={act}>
										{act}
									</SelectItem>
								))}
							</SelectContent>
						</Select>

						<Input
							value={actorUserInput}
							onChange={e => {
								setActorUserInput(e.target.value.replace(/\D/g, ""))
								setPage(1)
							}}
							placeholder="Actor User ID"
							className="h-9 w-36 rounded-full font-mono text-xs"
						/>

						<Input
							value={targetUserInput}
							onChange={e => {
								setTargetUserInput(e.target.value.replace(/\D/g, ""))
								setPage(1)
							}}
							placeholder="Target User ID"
							className="h-9 w-36 rounded-full font-mono text-xs"
						/>

						{hasFilters && (
							<Button variant="ghost" size="sm" className="h-9 px-3 text-xs" onClick={clearFilters}>
								<XIcon className="size-4" />
								Clear
							</Button>
						)}
					</div>

					<div className="text-on-surface-variant flex items-center gap-1.5 text-xs tabular-nums">
						<ClockCounterClockwiseIcon className="size-4" />
						<span>
							{total} {total === 1 ? "entry" : "entries"}
						</span>
					</div>
				</div>

				{error ? (
					<div className="bg-error-container text-on-error-container rounded-[16px] p-4 text-sm">
						Failed to load audit log.
					</div>
				) : (
					<div className="flex min-h-0 flex-1 flex-col overflow-auto">
						<Table className="min-w-[980px]">
							<TableHeader>
								<TableRow>
									<TableHead className="w-44">Time</TableHead>
									<TableHead>Actor</TableHead>
									<TableHead>Action</TableHead>
									<TableHead>Target</TableHead>
									<TableHead>Resource</TableHead>
									<TableHead>Detail</TableHead>
									<TableHead className="w-32">IP</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{isLoading ? (
									[...Array(8)].map((_, i) => (
										<TableRow key={i}>
											<TableCell>
												<Skeleton className="h-4 w-32" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-4 w-24" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-5 w-28" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-4 w-24" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-4 w-24" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-4 w-48" />
											</TableCell>
											<TableCell>
												<Skeleton className="h-4 w-20" />
											</TableCell>
										</TableRow>
									))
								) : entries.length === 0 ? (
									<TableRow>
										<TableCell colSpan={7} className="text-on-surface-variant py-10 text-center text-sm">
											No audit entries found.
										</TableCell>
									</TableRow>
								) : (
									entries.map(entry => (
										<TableRow key={entry.id}>
											<TableCell className="text-on-surface-variant text-xs whitespace-nowrap tabular-nums">
												{formatTimestamp(entry.createdAt)}
											</TableCell>
											<TableCell className="text-xs">
												{entry.actorUserId ? (
													<span className="font-medium">
														{entry.actorUsername ?? `User #${entry.actorUserId}`}{" "}
														<span className="text-on-surface-variant font-mono">#{entry.actorUserId}</span>
													</span>
												) : (
													<span className="text-on-surface-variant">System</span>
												)}
											</TableCell>
											<TableCell>
												<Badge variant="secondary" className="h-5.5 rounded-md font-mono text-[11px]">
													{entry.action}
												</Badge>
											</TableCell>
											<TableCell className="text-xs">
												{entry.targetUserId ? (
													<span>
														{entry.targetUsername ?? `User #${entry.targetUserId}`}{" "}
														<span className="text-on-surface-variant font-mono">#{entry.targetUserId}</span>
													</span>
												) : (
													<span className="text-on-surface-variant">None</span>
												)}
											</TableCell>
											<TableCell className="text-on-surface-variant font-mono text-xs">
												{entry.resourceType}
												{entry.resourceId ? `:${entry.resourceId}` : ""}
											</TableCell>
											<TableCell className="text-on-surface-variant max-w-xs truncate font-mono text-xs" title={entry.detail ?? ""}>
												{entry.detail ?? ""}
											</TableCell>
											<TableCell className="text-on-surface-variant font-mono text-xs">
												{entry.ipAddress ?? ""}
											</TableCell>
										</TableRow>
									))
								)}
							</TableBody>
						</Table>
					</div>
				)}

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}

export default AdminAudit
