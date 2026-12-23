import Header from "@/app/shared/components/common/header"
import { useAuth } from "@/app/shared/hooks/auth/use-auth"
import { Container } from "@/app/shared/pages/layout/layout"

import { AimeCardVisibility } from "../components/account/aime-card-visibility"
import { ChangePassword } from "../components/account/change-password"
import { ChangeUsername } from "../components/account/change-username"

const GeneralPage = () => {
	const { user } = useAuth()
	if (!user) return null

	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header title="Account Settings" />
			<div className="flex min-h-0 w-full flex-1 flex-col gap-4 px-4 py-4 sm:px-6 lg:overflow-hidden lg:px-8">
				<section className="bg-surface-container-low flex flex-col gap-4 rounded-[24px] p-5">
					<div className="space-y-2">
						<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
							Username
						</div>
						<ChangeUsername username={user.username} />
					</div>

					<div className="space-y-2">
						<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
							Password
						</div>
						<ChangePassword />
					</div>
				</section>

				<section className="bg-surface-container-low flex flex-col gap-2.5 rounded-[24px] p-5">
					<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
						Privacy
					</div>
					<AimeCardVisibility hideAimeCard={user.hideAimeCard ?? true} />
				</section>
			</div>
		</Container>
	)
}

export default GeneralPage
