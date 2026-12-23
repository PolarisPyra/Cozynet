import { MaimaiDxVersionManager } from "@/app/features/maimaidx/components/settings/version-management"
import Header from "@/app/shared/components/common/header"
import { Container } from "@/app/shared/pages/layout/layout"

export function MaimaiDxSettings() {
	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header title="maimai DX Settings" />
			<div className="flex min-h-0 w-full flex-1 flex-col px-4 py-4 sm:px-6 lg:overflow-hidden lg:px-8">
				<MaimaiDxVersionManager />
			</div>
		</Container>
	)
}
