import React from "react"

import ChunithmGameOptions from "@/app/features/chunithm/components/settings/game-options"
import SongManagement from "@/app/features/chunithm/components/settings/song-management"
import TeamManagement from "@/app/features/chunithm/components/settings/team-management"
import TicketManagement from "@/app/features/chunithm/components/settings/ticket-management"
import UpdateUsernameBox from "@/app/features/chunithm/components/settings/update-username"
import ChunithmVersionManager from "@/app/features/chunithm/components/settings/version-management"
import Header from "@/app/shared/components/common/header"
import { Container } from "@/app/shared/pages/layout/layout"

interface GameSettingsProps {
	onUpdate?: () => void
}

const ChunithmSettingsPage: React.FC<GameSettingsProps> = () => {
	return (
		<Container className="flex flex-col lg:overflow-hidden">
			<Header title="CHUNITHM Settings" />
			<div className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 lg:px-8">
				<section className="bg-surface-container-low flex w-full flex-col gap-4 rounded-[24px] p-5">
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
						<div className="flex flex-col gap-2">
							<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Profile
							</div>
							<div className="bg-surface-container flex flex-1 flex-col gap-3 rounded-[20px] p-4">
								<UpdateUsernameBox />
								<ChunithmVersionManager />
							</div>
						</div>

						<div className="flex flex-col gap-2">
							<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Team
							</div>
							<div className="bg-surface-container flex flex-1 flex-col gap-3 rounded-[20px] p-4">
								<TeamManagement />
							</div>
						</div>

						<div className="flex flex-col gap-2 md:col-span-2 xl:col-span-1">
							<div className="text-on-surface-variant px-0.5 text-[11px] font-bold tracking-wider uppercase">
								Unlocks &amp; Tickets
							</div>
							<div className="bg-surface-container flex flex-1 flex-col justify-center gap-2.5 rounded-[20px] p-4">
								<SongManagement />
								<TicketManagement />
							</div>
						</div>
					</div>
				</section>

				<ChunithmGameOptions />
			</div>
		</Container>
	)
}

export default ChunithmSettingsPage
