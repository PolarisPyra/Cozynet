import { useCallback, useEffect, useRef, useState } from "react"

import { ArrowsClockwiseIcon, DownloadSimpleIcon, FileArrowUpIcon, ShieldWarningIcon } from "@phosphor-icons/react"
import { toast } from "sonner"

import {
	binToHex,
	decodeIcfEntries,
	decryptIcf,
	encodeIcfEntries,
	encryptIcf,
	getIcfSanityError,
	hexToBin,
	inferIcfFilename,
	xxdDecode,
	xxdEncode
} from "@/app/features/admin/utils/icf"
import { Alert, AlertDescription } from "@/app/shared/components/ui/alert"
import { Button } from "@/app/shared/components/ui/button"
import { Label } from "@/app/shared/components/ui/label"
import { Switch } from "@/app/shared/components/ui/switch"
import { Textarea } from "@/app/shared/components/ui/textarea"

const EMPTY_DATA = new Uint8Array(0x40)
const STORAGE_KEY = "admin-icf-editor"

type EditorState = {
	data: Uint8Array
	entries: string[]
	error: string
}

function cloneData(data: Uint8Array) {
	return new Uint8Array(data)
}

/** All zeros is the editor's own placeholder, not an ICF that failed to load. */
function isBlank(data: Uint8Array) {
	return data.every(byte => byte === 0)
}

function getEmptyState(): EditorState {
	return { data: cloneData(EMPTY_DATA), entries: ["SXXXACA0"], error: "" }
}

function getInitialState(): EditorState {
	if (typeof window === "undefined") {
		return getEmptyState()
	}

	const stored = window.localStorage.getItem(STORAGE_KEY)
	if (!stored) {
		return getEmptyState()
	}

	const bytes = hexToBin(stored)
	if (!bytes) {
		return { ...getEmptyState(), error: "Saved ICF state invalid" }
	}

	if (isBlank(bytes)) {
		return getEmptyState()
	}

	return {
		data: bytes,
		entries: decodeIcfEntries(bytes),
		error: getIcfSanityError(bytes) ?? ""
	}
}

export const IcfEditor = function () {
	const fileInputRef = useRef<HTMLInputElement>(null)
	const [state, setState] = useState<EditorState>(() => getInitialState())
	const [dumpValue, setDumpValue] = useState("")
	const [isBusy, setIsBusy] = useState(false)
	const [showDecryptedDump, setShowDecryptedDump] = useState(true)

	const persist = useCallback((data: Uint8Array) => {
		window.localStorage.setItem(STORAGE_KEY, binToHex(data))
	}, [])

	const importData = useCallback(
		(data: Uint8Array) => {
			const next = cloneData(data)
			setState({
				data: next,
				entries: decodeIcfEntries(next),
				error: getIcfSanityError(next) ?? ""
			})
			persist(next)
		},
		[persist]
	)

	useEffect(() => {
		let cancelled = false

		async function renderDump() {
			if (showDecryptedDump) {
				if (!cancelled) {
					setDumpValue(xxdEncode(state.data))
				}
				return
			}

			const encrypted = await encryptIcf(state.data)
			if (!cancelled) {
				setDumpValue(xxdEncode(encrypted ?? state.data))
			}
		}

		void renderDump()

		return () => {
			cancelled = true
		}
	}, [showDecryptedDump, state.data])

	const loadFromBytes = useCallback(
		async (bytes: Uint8Array) => {
			const directError = getIcfSanityError(bytes)
			if (!directError) {
				importData(bytes)
				return
			}

			const decrypted = await decryptIcf(bytes)
			if (decrypted && !getIcfSanityError(decrypted)) {
				importData(decrypted)
				toast.success("Encrypted ICF loaded")
				return
			}

			setState(current => ({ ...current, error: directError }))
		},
		[importData]
	)

	const handleFile = useCallback(
		async (file: File) => {
			setIsBusy(true)
			try {
				const buffer = await file.slice(0, 0x2800).arrayBuffer()
				await loadFromBytes(new Uint8Array(buffer))
			} catch (error) {
				console.error("Failed to load ICF file", error)
				toast.error("Failed to load ICF file")
			} finally {
				setIsBusy(false)
			}
		},
		[loadFromBytes]
	)

	const handleEntriesChange = useCallback(
		(value: string) => {
			const entries = value
				.split("\n")
				.map(line => line.trim())
				.filter((line, index, lines) => index < lines.length - 1 || line.length > 0)

			if (entries.length === 0) {
				entries.push("")
			}

			const encoded = encodeIcfEntries(entries, state.data)
			if (typeof encoded[0] === "string") {
				setState(current => ({
					...current,
					entries,
					error: encoded[0] as string
				}))
				return
			}

			const nextData = cloneData(encoded[0] as Uint8Array)
			setState({
				data: nextData,
				entries,
				error: ""
			})
			persist(nextData)
		},
		[persist, state.data]
	)

	const handleDumpChange = useCallback(
		async (value: string) => {
			setDumpValue(value)
			const decoded = xxdDecode(value)
			if (!decoded) {
				setState(current => ({ ...current, error: "Malformed Hex Dump" }))
				return
			}

			if (isBlank(decoded)) {
				setState({ ...getEmptyState(), data: cloneData(decoded) })
				return
			}

			let data: Uint8Array = decoded
			if (!showDecryptedDump) {
				const decrypted = await decryptIcf(decoded)
				if (!decrypted) {
					setState(current => ({ ...current, error: "Malformed Hex Dump" }))
					return
				}
				data = decrypted
			} else if (getIcfSanityError(decoded)) {
				const decrypted = await decryptIcf(decoded)
				if (decrypted && !getIcfSanityError(decrypted)) {
					data = decrypted
				}
			}

			setState({
				data: cloneData(data),
				entries: decodeIcfEntries(data),
				error: getIcfSanityError(data) ?? ""
			})
		},
		[showDecryptedDump]
	)

	const handleDumpBlur = useCallback(() => {
		if (isBlank(state.data)) {
			window.localStorage.removeItem(STORAGE_KEY)
		} else if (!state.error) {
			persist(state.data)
		}
	}, [persist, state.data, state.error])

	const handleSave = useCallback(async () => {
		setIsBusy(true)
		try {
			const encrypted = await encryptIcf(state.data)
			if (!encrypted) {
				toast.error("Failed to encrypt ICF")
				return
			}

			const name = inferIcfFilename(state.data) ?? "ICF1"
			const url = URL.createObjectURL(new Blob([encrypted as BlobPart], { type: "application/octet-stream" }))
			const link = document.createElement("a")
			link.href = url
			link.download = name
			document.body.appendChild(link)
			link.click()
			link.remove()
			URL.revokeObjectURL(url)
		} catch (error) {
			console.error("Failed to save ICF", error)
			toast.error("Failed to save ICF")
		} finally {
			setIsBusy(false)
		}
	}, [state.data])

	const handleReset = useCallback(() => {
		window.localStorage.removeItem(STORAGE_KEY)
		setState(getEmptyState())
	}, [])

	return (
		<div className="flex min-h-0 flex-1 flex-col gap-4">
			<input
				ref={fileInputRef}
				type="file"
				accept="*/*"
				className="hidden"
				onChange={event => {
					const file = event.target.files?.[0]
					if (file) {
						void handleFile(file)
					}
					event.target.value = ""
				}}
			/>

			<div className="bg-surface-container flex shrink-0 flex-col gap-3 rounded-[20px] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
				<div className="flex items-center gap-3">
					<Switch id="icf-decrypted-dump" checked={showDecryptedDump} onCheckedChange={setShowDecryptedDump} />
					<Label htmlFor="icf-decrypted-dump" className="text-on-surface text-sm font-medium">
						Show decrypted dump
					</Label>
				</div>

				<div className="flex flex-wrap items-center gap-2">
					<Button variant="tonal" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isBusy}>
						<FileArrowUpIcon className="size-4" />
						Load ICF
					</Button>
					<Button size="sm" onClick={() => void handleSave()} disabled={Boolean(state.error) || isBlank(state.data) || isBusy}>
						<DownloadSimpleIcon className="size-4" />
						Export ICF
					</Button>
					<Button variant="ghost" size="sm" onClick={handleReset} disabled={isBusy}>
						<ArrowsClockwiseIcon className="size-4" />
						Reset
					</Button>
				</div>
			</div>

			{state.error ? (
				<Alert variant="destructive" className="shrink-0">
					<ShieldWarningIcon className="size-[18px]" />
					<AlertDescription>{state.error}</AlertDescription>
				</Alert>
			) : null}

			<div className="grid min-h-0 flex-1 gap-4 xl:grid-cols-2">
				<div className="flex min-h-0 flex-col gap-2">
					<Label htmlFor="icf-entries" className="text-on-surface-variant shrink-0 text-xs font-semibold">
						Entries
					</Label>
					<Textarea
						id="icf-entries"
						value={state.entries.join("\n")}
						onChange={event => handleEntriesChange(event.target.value)}
						className="min-h-48 flex-1 resize-none rounded-[20px] p-4 font-mono text-xs leading-relaxed"
						spellCheck={false}
					/>
				</div>
				<div className="flex min-h-0 flex-col gap-2">
					<Label htmlFor="icf-dump" className="text-on-surface-variant shrink-0 text-xs font-semibold">
						Hex Dump
					</Label>
					<Textarea
						id="icf-dump"
						value={dumpValue}
						onChange={event => void handleDumpChange(event.target.value)}
						onBlur={handleDumpBlur}
						className="min-h-48 flex-1 resize-none rounded-[20px] p-4 font-mono text-xs leading-relaxed"
						spellCheck={false}
					/>
				</div>
			</div>
		</div>
	)
}
