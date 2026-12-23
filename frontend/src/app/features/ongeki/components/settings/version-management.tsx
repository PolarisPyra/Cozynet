import { toast } from "sonner"

import { useOngekiVersion, useOngekiVersions, useUpdateOngekiVersion } from "@/app/features/ongeki/hooks"
import { VersionManagement } from "@/app/shared/components/common/version-management"
import { OngekiVersions } from "@/app/shared/utils/ongeki"

const OngekiVersionManager = () => {
	const version = useOngekiVersion()
	const { data: availableVersions } = useOngekiVersions()
	const { mutate: updateVersion, isPending } = useUpdateOngekiVersion()

	const handleUpdateVersion = (version: number) => {
		updateVersion(version, {
			onSuccess: () => toast.success("Ongeki version updated successfully!"),
			onError: () => toast.error("Failed to update Ongeki version")
		})
	}

	return (
		<VersionManagement
			title="Game Version"
			currentVersion={version}
			availableVersions={availableVersions}
			isUpdating={isPending}
			onUpdateVersion={handleUpdateVersion}
			versions={OngekiVersions}
			buttonLabel="Apply"
			updatingLabel="Saving..."
			embedded
		/>
	)
}

export default OngekiVersionManager
