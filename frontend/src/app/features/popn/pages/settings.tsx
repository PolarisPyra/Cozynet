import PopnGameOptions from "@/app/features/popn/components/settings/game-options"
import Header from "@/app/shared/components/common/header"
import { Container } from "@/app/shared/pages/layout/layout"

export function PopnSettingsPage() {
	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header title="Pop'n Music Settings" />
			<div className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8">
				<PopnGameOptions />
			</div>
		</Container>
	)
}

export default PopnSettingsPage
