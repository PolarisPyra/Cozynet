import Header from "@/app/shared/components/common/header"
import { Container } from "@/app/shared/pages/layout/layout"

import { CardManagement } from "../components/account/card-management"

const BemaniPage = () => (
	<Container>
		<Header title="BEMANI" />
		<div className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8">
			<CardManagement />
		</div>
	</Container>
)

export default BemaniPage
