import { IcfEditor } from "@/app/features/admin/components/icf-editor"
import Header from "@/app/shared/components/common/header"
import { Card, CardContent } from "@/app/shared/components/ui/card"
import { Body, Container } from "@/app/shared/pages/layout/layout"

const IcfEditorPage = () => {
	return (
		<Container>
			<Header title="ICF Editor" />
			<Body size="wide">
				<Card className="flex min-h-0 flex-1 flex-col rounded-[28px] py-0">
					<CardContent className="flex min-h-0 flex-1 flex-col p-5">
						<IcfEditor />
					</CardContent>
				</Card>
			</Body>
		</Container>
	)
}

export default IcfEditorPage
