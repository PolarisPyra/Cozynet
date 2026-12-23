import ItemManagement from "@/app/features/ongeki/components/settings/item-management"
import UpdateUsernameBox from "@/app/features/ongeki/components/settings/update-username"
import OngekiVersionManager from "@/app/features/ongeki/components/settings/version-management"
import Header from "@/app/shared/components/common/header"
import { Container } from "@/app/shared/pages/layout/layout"

export function OngekiSettingsPage() {
	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header title="O.N.G.E.K.I. Settings" />
			<div className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8">
				<section className="bg-surface-container-low flex w-full flex-col gap-2.5 rounded-[24px] p-5">
					<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">Profile</div>
					<div className="bg-surface-container grid grid-cols-1 gap-4 rounded-[20px] p-4 md:grid-cols-2">
						<UpdateUsernameBox />
						<OngekiVersionManager />
					</div>
				</section>

				<ItemManagement />
			</div>
		</Container>
	)
}
