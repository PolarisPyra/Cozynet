import { MonitorIcon } from "@phosphor-icons/react"

import Header from "@/app/shared/components/common/header"
import { Pagination } from "@/app/shared/components/common/pagination"
import Spinner from "@/app/shared/components/common/spinner"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/shared/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/app/shared/components/ui/table"
import { usePagination } from "@/app/shared/hooks/use-pagination"
import { useViewportTable } from "@/app/shared/hooks/use-viewport-layout"
import { useCurrentArcade } from "@/app/shared/hooks/users"
import { Body, Container, EmptyState } from "@/app/shared/pages/layout/layout"

const CabinetsPage = () => {
	const { data: currentArcades, isLoading } = useCurrentArcade()
	const { containerRef, pageSize } = useViewportTable({ rowHeight: 58, headerHeight: 118, fallback: 10 })
	const { page, setPage, totalPages, paged } = usePagination(currentArcades ?? [], pageSize)

	return (
		<Container>
			<Header title="Cabinets" />
			<Body className="gap-3.5">
				<div ref={containerRef} className="flex min-h-0 flex-1 flex-col">
					<Card className="flex max-h-full flex-col gap-0 overflow-hidden rounded-[28px] py-0">
						<CardHeader className="shrink-0 px-6 pt-5 pb-2">
							<CardTitle>Assigned Cabinets</CardTitle>
						</CardHeader>
						<CardContent className="flex min-h-0 flex-col p-0">
							{isLoading ? (
								<div className="text-on-surface-variant flex items-center justify-center gap-3 p-10 text-sm">
									<Spinner size={20} />
									<span>Loading cabinets...</span>
								</div>
							) : paged.length > 0 ? (
								<Table containerClassName="bg-transparent rounded-none px-4 pt-0 pb-3">
									<TableHeader>
										<TableRow>
											<TableHead>Name</TableHead>
											<TableHead>PCB ID</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{paged.map(machine => (
											<TableRow key={machine.id}>
												<TableCell className="font-display text-on-surface font-semibold">
													{machine.name || machine.nickname || "Assigned Cabinet"}
												</TableCell>
												<TableCell>
													<code className="bg-surface-container-highest/65 text-on-surface-variant inline-block rounded-md px-2.5 py-1 font-mono text-xs break-all">
														{machine.pcbid || "Not assigned"}
													</code>
												</TableCell>
											</TableRow>
										))}
									</TableBody>
								</Table>
							) : (
								<EmptyState
									icon={<MonitorIcon className="h-5 w-5" />}
									title="No cabinets assigned"
									description="Cabinets linked to your account will appear here."
									className="rounded-none bg-transparent py-10"
								/>
							)}
						</CardContent>
					</Card>
				</div>

				<div className="shrink-0">
					<Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
				</div>
			</Body>
		</Container>
	)
}

export default CabinetsPage
