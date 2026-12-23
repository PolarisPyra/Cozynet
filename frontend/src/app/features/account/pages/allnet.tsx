import Header from "@/app/shared/components/common/header"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/shared/components/ui/card"
import { Body, Container } from "@/app/shared/pages/layout/layout"

import { ArcadeLocation } from "../components/account/arcade-location"
import { ArcadeName } from "../components/account/arcade-name"

const AllnetPage = () => (
	<Container>
		<Header title="ALLNET" />
		<Body>
			<div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
				<Card className="rounded-[28px]">
					<CardHeader>
						<CardTitle>Arcade Name</CardTitle>
					</CardHeader>
					<CardContent>
						<ArcadeName hideHeader />
					</CardContent>
				</Card>
				<Card className="rounded-[28px]">
					<CardHeader>
						<CardTitle>Arcade Location</CardTitle>
					</CardHeader>
					<CardContent>
						<ArcadeLocation hideHeader />
					</CardContent>
				</Card>
			</div>
		</Body>
	</Container>
)

export default AllnetPage
