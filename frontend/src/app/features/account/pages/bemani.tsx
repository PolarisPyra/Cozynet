import Header from "@/app/shared/components/common/header"
import { Body, Container } from "@/app/shared/pages/layout/layout"

import { CardManagement } from "../components/account/card-management"

const BemaniPage = () => (
	<Container>
		<Header title="BEMANI" />
		<Body size="narrow">
			<CardManagement />
		</Body>
	</Container>
)

export default BemaniPage
