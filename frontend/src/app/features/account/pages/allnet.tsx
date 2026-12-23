import Header from "@/app/shared/components/common/header"
import { Container } from "@/app/shared/pages/layout/layout"

import { ArcadeLocation } from "../components/account/arcade-location"
import { ArcadeName } from "../components/account/arcade-name"

const AllnetPage = () => (
	<Container>
		<Header title="ALLNET" />
		<div className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8">
			<section className="bg-surface-container-low flex shrink-0 flex-col gap-3 rounded-[24px] p-5">
				<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">Arcade Name</div>
				<ArcadeName hideHeader />
			</section>

			<section className="bg-surface-container-low flex shrink-0 flex-col gap-3 rounded-[24px] p-5">
				<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
					Arcade Location
				</div>
				<ArcadeLocation hideHeader />
			</section>
		</div>
	</Container>
)

export default AllnetPage
