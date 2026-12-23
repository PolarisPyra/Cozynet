import { Nameplate } from "@/app/features/ongeki/components/userbox/nameplate"
import { useOngekiVersion } from "@/app/features/ongeki/hooks"
import Header from "@/app/shared/components/common/header"
import { UserboxPageShell, UserboxSetupRequired } from "@/app/shared/components/userbox/userbox-page-shell"
import { Container } from "@/app/shared/pages/layout/layout"

const OngekiUserbox = () => {
	const version = useOngekiVersion()

	if (!version) {
		return (
			<Container>
				<Header title="Userbox" />
				<UserboxSetupRequired>Please set your O.N.G.E.K.I. version in settings first.</UserboxSetupRequired>
			</Container>
		)
	}

	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header title="Userbox" />
			<UserboxPageShell>
				<Nameplate />
			</UserboxPageShell>
		</Container>
	)
}

export default OngekiUserbox
