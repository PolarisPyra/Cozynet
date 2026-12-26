import type {
	ModValidationResult,
	MultiNumberModDef,
	NumberModDef,
	PatchModDef,
	PatchModValue,
	PatcherContainerDef,
	PatcherValidationResult,
	PatcherVersionDef
} from "../types"

const DOS_EXECUTABLE_MAGIC = [0x4d, 0x5a]
const PE_EXECUTABLE_MAGIC = [0x50, 0x45, 0x00, 0x00]
const PE_ROM_MAGIC = 0x107
const PE32_MAGIC = 0x10b
const PE32_PLUS_MAGIC = 0x20b
const OFFSET_IMAGE_OPTIONAL_HEADER32_NUMBER_OF_RVAS = 0x5c
const OFFSET_IMAGE_OPTIONAL_HEADER64_NUMBER_OF_RVAS = 0x6c
const SIZEOF_IMAGE_IMPORT_DESCRIPTOR = 0x28
const CRACKPROOF_KERNEL32_DLL = [
	0x4b, 0x65, 0x52, 0x6e, 0x45, 0x6c, 0x33, 0x32, 0x2e, 0x64, 0x4c, 0x6c, 0x00
] // "KeRnEl32.dLl\0"

export function bytesMatch(buffer: Uint8Array, offset: number, bytes: number[]): boolean {
	if (offset < 0 || offset + bytes.length > buffer.length) return false
	for (let i = 0; i < bytes.length; i++) {
		if (buffer[offset + i] !== bytes[i]) return false
	}
	return true
}

export function replaceBytes(buffer: Uint8Array, offset: number, bytes: ArrayLike<number>): void {
	for (let i = 0; i < bytes.length; i++) {
		buffer[offset + i] = bytes[i]
	}
}

export function bytesToHex(bytes: ArrayLike<number>): string {
	let out = ""
	for (let i = 0; i < bytes.length; i++) {
		out += bytes[i].toString(16).toUpperCase().padStart(2, "0")
	}
	return out
}

export function hexToBytes(hex: string): number[] {
	const bytes: number[] = []
	for (let i = 0; i < hex.length; i += 2) {
		bytes.push(parseInt(hex.slice(i, i + 2), 16))
	}
	return bytes
}

export function formatBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
	return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/**
 * Checks whether a PE executable is packed with HyperTech CrackProof
 * by checking if the first DLL import is "KeRnEl32.dLl".
 * Non-PE files (e.g. chu.acf) return undefined.
 */
export function checkUnpackedExecutable(dllFile: Uint8Array): string | undefined {
	if (dllFile.length < 0x40 || !bytesMatch(dllFile, 0x00, DOS_EXECUTABLE_MAGIC)) {
		return undefined
	}

	const view = new DataView(dllFile.buffer, dllFile.byteOffset, dllFile.byteLength)
	const peHeaderOffset = view.getUint32(0x3c, true)

	if (peHeaderOffset + 0x18 > dllFile.length || !bytesMatch(dllFile, peHeaderOffset, PE_EXECUTABLE_MAGIC)) {
		return undefined
	}

	const numberOfSections = view.getUint16(peHeaderOffset + 0x06, true)
	const sizeOfOptionalHeader = view.getUint16(peHeaderOffset + 0x14, true)
	const startOfOptionalHeader = peHeaderOffset + 0x18
	const startOfSections = startOfOptionalHeader + sizeOfOptionalHeader

	if (startOfSections + numberOfSections * 0x28 > dllFile.length) {
		return undefined
	}

	const rva2offset = (rva: number): number => {
		for (let i = 0; i < numberOfSections; i++) {
			const sectionHeaderOffset = startOfSections + 0x28 * i
			const virtualSize = view.getUint32(sectionHeaderOffset + 0x08, true)
			const virtualAddress = view.getUint32(sectionHeaderOffset + 0x0c, true)
			const pointerToRawData = view.getUint32(sectionHeaderOffset + 0x14, true)

			if (virtualAddress <= rva && virtualAddress + virtualSize > rva) {
				return rva - virtualAddress + pointerToRawData
			}
		}
		return -1
	}

	const magic = view.getUint16(startOfOptionalHeader, true)
	if (magic !== PE_ROM_MAGIC && magic !== PE32_MAGIC && magic !== PE32_PLUS_MAGIC) {
		return `Unknown PE format ${magic}.`
	}

	const numberOfRvaAndSizesOffset =
		startOfOptionalHeader +
		(magic === PE32_PLUS_MAGIC
			? OFFSET_IMAGE_OPTIONAL_HEADER64_NUMBER_OF_RVAS
			: OFFSET_IMAGE_OPTIONAL_HEADER32_NUMBER_OF_RVAS)

	if (numberOfRvaAndSizesOffset + 0x14 > dllFile.length) {
		return undefined
	}

	const numberOfRvaAndSizes = view.getUint32(numberOfRvaAndSizesOffset, true)
	if (numberOfRvaAndSizes < 2) {
		return undefined
	}

	const startOfDataDirectories = numberOfRvaAndSizesOffset + 0x04
	const importDirectoryRva = view.getUint32(startOfDataDirectories + 0x08, true)
	const importDirectorySize = view.getUint32(startOfDataDirectories + 0x0c, true)

	if (importDirectorySize < SIZEOF_IMAGE_IMPORT_DESCRIPTOR) {
		return undefined
	}

	const importDirectoryOffset = rva2offset(importDirectoryRva)
	if (importDirectoryOffset === -1 || importDirectoryOffset + 16 > dllFile.length) {
		return "Could not convert import directory RVA to offset."
	}

	const importDllNameRva = view.getUint32(importDirectoryOffset + 12, true)
	const importDllNameOffset = rva2offset(importDllNameRva)
	if (importDllNameOffset === -1) {
		return "Could not convert import DLL name RVA to offset."
	}

	if (bytesMatch(dllFile, importDllNameOffset, CRACKPROOF_KERNEL32_DLL)) {
		return "This executable is packed with CrackProof. Please obtain an unpacked executable."
	}

	return undefined
}

function readInteger(
	buffer: Uint8Array,
	offset: number,
	size: 1 | 2 | 4,
	signed: boolean,
	littleEndian: boolean
): number {
	const arr = new Uint8Array(size)
	for (let i = 0; i < size; i++) {
		arr[i] = buffer[offset + i]
	}
	const view = new DataView(arr.buffer)
	if (size === 1) return signed ? view.getInt8(0) : view.getUint8(0)
	if (size === 2) return signed ? view.getInt16(0, littleEndian) : view.getUint16(0, littleEndian)
	return signed ? view.getInt32(0, littleEndian) : view.getUint32(0, littleEndian)
}

function encodeInteger(value: number, size: 1 | 2 | 4, signed: boolean, littleEndian: boolean): Uint8Array {
	const arr = new Uint8Array(size)
	const view = new DataView(arr.buffer)
	if (size === 1) {
		if (signed) view.setInt8(0, value)
		else view.setUint8(0, value)
	} else if (size === 2) {
		if (signed) view.setInt16(0, value, littleEndian)
		else view.setUint16(0, value, littleEndian)
	} else {
		if (signed) view.setInt32(0, value, littleEndian)
		else view.setUint32(0, value, littleEndian)
	}
	return arr
}

function checkMultiNumberState(
	mod: MultiNumberModDef,
	buffer: Uint8Array
): { status: "on" | "off" | "invalid"; value: number } {
	let allOff = true
	for (const site of mod.sites) {
		if (!bytesMatch(buffer, site.offset, site.off)) {
			allOff = false
			break
		}
	}
	if (allOff) {
		return { status: "off", value: mod.defaultValue }
	}

	let sharedVal: number | null = null
	for (const site of mod.sites) {
		const mult = site.multiplier ?? 1
		const valOff = site.offset + site.onPrefix.length
		const sufOff = valOff + mod.size

		if (
			valOff + mod.size > buffer.length ||
			!bytesMatch(buffer, site.offset, site.onPrefix) ||
			!bytesMatch(buffer, sufOff, site.onSuffix)
		) {
			return { status: "invalid", value: mod.defaultValue }
		}

		const raw = readInteger(buffer, valOff, mod.size, mod.signed ?? false, mod.littleEndian ?? true)
		if (raw % mult !== 0) {
			return { status: "invalid", value: mod.defaultValue }
		}

		const baseVal = raw / mult
		if (sharedVal === null) {
			sharedVal = baseVal
		} else if (sharedVal !== baseVal) {
			return { status: "invalid", value: mod.defaultValue }
		}
	}

	return { status: "on", value: sharedVal ?? mod.defaultValue }
}

function validateMod(mod: PatchModDef, buffer: Uint8Array): ModValidationResult {
	switch (mod.type) {
		case "standard": {
			let status: "" | "on" | "off" = ""
			for (const seg of mod.patches) {
				if (bytesMatch(buffer, seg.offset, seg.off)) {
					if (status === "") status = "off"
					else if (status !== "off") {
						return {
							valid: false,
							state: "invalid",
							error: `"${mod.name}" has an on/off mismatch across patch offsets.`
						}
					}
				} else if (bytesMatch(buffer, seg.offset, seg.on)) {
					if (status === "") status = "on"
					else if (status !== "on") {
						return {
							valid: false,
							state: "invalid",
							error: `"${mod.name}" has an on/off mismatch across patch offsets.`
						}
					}
				} else {
					return {
						valid: false,
						state: "invalid",
						error: `"${mod.name}" is neither on nor off. Have you got the right file?`
					}
				}
			}
			return { valid: true, state: status === "on" ? "on" : "off" }
		}

		case "union": {
			for (let i = 0; i < mod.patches.length; i++) {
				if (bytesMatch(buffer, mod.offset, mod.patches[i].patch)) {
					return { valid: true, state: i === 0 ? "off" : "on" }
				}
			}
			return {
				valid: false,
				state: "invalid",
				error: `"${mod.name}" doesn't match any known option. Have you got the right file?`
			}
		}

		case "number": {
			if (mod.offset < 0 || mod.offset + mod.size > buffer.length) {
				return {
					valid: false,
					state: "invalid",
					error: `"${mod.name}" offset is outside the loaded file.`
				}
			}
			return { valid: true, state: "custom" }
		}

		case "multiNumber": {
			const state = checkMultiNumberState(mod, buffer)
			if (state.status === "invalid") {
				return {
					valid: false,
					state: "invalid",
					error: `"${mod.name}" is neither on nor off. Have you got the right file?`
				}
			}
			return { valid: true, state: state.status }
		}

		case "hex": {
			if (mod.offset < 0 || mod.offset + mod.off.length > buffer.length) {
				return {
					valid: false,
					state: "invalid",
					error: `"${mod.name}" offset is outside the loaded file.`
				}
			}
			const isDefault = bytesMatch(buffer, mod.offset, mod.off)
			return { valid: true, state: isDefault ? "off" : "custom" }
		}
	}
}

export function validatePatcher(patcher: PatcherVersionDef, buffer: Uint8Array): PatcherValidationResult {
	const modResults: ModValidationResult[] = []
	const errors: string[] = []
	let validCount = 0

	for (const mod of patcher.mods) {
		const res = validateMod(mod, buffer)
		modResults.push(res)
		if (res.valid) {
			validCount++
		} else if (res.error) {
			errors.push(res.error)
		}
	}

	const totalCount = patcher.mods.length
	const matchPercent = totalCount > 0 ? (validCount / totalCount) * 100 : 100

	return {
		isFullMatch: validCount === totalCount,
		validCount,
		totalCount,
		matchPercent,
		modResults,
		errors
	}
}

export function readPatchValues(patcher: PatcherVersionDef, buffer: Uint8Array): PatchModValue[] {
	return patcher.mods.map(mod => {
		switch (mod.type) {
			case "standard": {
				const res = validateMod(mod, buffer)
				return { type: "standard", enabled: res.valid && res.state === "on" }
			}
			case "union": {
				const idx = mod.patches.findIndex(p => bytesMatch(buffer, mod.offset, p.patch))
				return { type: "union", selectedIndex: idx >= 0 ? idx : 0 }
			}
			case "number": {
				if (mod.offset < 0 || mod.offset + mod.size > buffer.length) {
					return { type: "number", value: String(mod.min ?? 0) }
				}
				const val = readInteger(buffer, mod.offset, mod.size, true, mod.littleEndian ?? true)
				return { type: "number", value: String(val) }
			}
			case "multiNumber": {
				const state = checkMultiNumberState(mod, buffer)
				return { type: "multiNumber", value: String(state.value) }
			}
			case "hex": {
				if (mod.offset < 0 || mod.offset + mod.off.length > buffer.length) {
					return { type: "hex", mode: "default", hex: bytesToHex(mod.off) }
				}
				if (bytesMatch(buffer, mod.offset, mod.off)) {
					return { type: "hex", mode: "default", hex: bytesToHex(mod.off) }
				}
				return {
					type: "hex",
					mode: "custom",
					hex: bytesToHex(buffer.slice(mod.offset, mod.offset + mod.off.length))
				}
			}
		}
	})
}

export function isModValueModified(current: PatchModValue, initial: PatchModValue): boolean {
	if (current.type !== initial.type) return true
	switch (current.type) {
		case "standard":
			return current.enabled !== (initial as typeof current).enabled
		case "union":
			return current.selectedIndex !== (initial as typeof current).selectedIndex
		case "number":
		case "multiNumber":
			return current.value.trim() !== (initial as typeof current).value.trim()
		case "hex": {
			const init = initial as typeof current
			if (current.mode !== init.mode) return true
			if (current.mode === "default") return false
			return current.hex.trim().toUpperCase() !== init.hex.trim().toUpperCase()
		}
	}
}

export function isModActive(mod: PatchModDef, val: PatchModValue): boolean {
	switch (val.type) {
		case "standard":
			return val.enabled
		case "union":
			return val.selectedIndex !== 0
		case "number":
			return false
		case "multiNumber":
			return Number(val.value) !== (mod as MultiNumberModDef).defaultValue
		case "hex":
			return val.mode === "custom"
	}
}

export function validateNumberRange(mod: NumberModDef | MultiNumberModDef, rawValue: string): string | null {
	const trimmed = rawValue.trim()
	if (trimmed === "" || !/^-?\d+$/.test(trimmed)) {
		return `"${mod.name}" must be a valid integer.`
	}
	const num = parseInt(trimmed, 10)
	if (mod.min !== undefined && num < mod.min) {
		return `"${mod.name}" must be at least ${mod.min}.`
	}
	if (mod.max !== undefined && num > mod.max) {
		return `"${mod.name}" must be at most ${mod.max}.`
	}
	return null
}

export type ApplyPatchResult =
	| { ok: true; patched: Uint8Array }
	| { ok: false; errors: string[] }

export function applyPatchValues(
	patcher: PatcherVersionDef,
	sourceBuffer: Uint8Array,
	values: PatchModValue[]
): ApplyPatchResult {
	const patched = new Uint8Array(sourceBuffer)
	const errors: string[] = []

	for (let i = 0; i < patcher.mods.length; i++) {
		const mod = patcher.mods[i]
		const val = values[i]
		if (!val) continue

		switch (mod.type) {
			case "standard": {
				if (val.type !== "standard") break
				for (const seg of mod.patches) {
					const bytes = val.enabled ? seg.on : seg.off
					if (seg.offset < 0 || seg.offset + bytes.length > patched.length) {
						errors.push(`"${mod.name}" offset 0x${seg.offset.toString(16)} is outside the file.`)
						continue
					}
					replaceBytes(patched, seg.offset, bytes)
				}
				break
			}

			case "union": {
				if (val.type !== "union") break
				const option = mod.patches[val.selectedIndex] ?? mod.patches[0]
				if (mod.offset < 0 || mod.offset + option.patch.length > patched.length) {
					errors.push(`"${mod.name}" offset 0x${mod.offset.toString(16)} is outside the file.`)
					break
				}
				replaceBytes(patched, mod.offset, option.patch)
				break
			}

			case "number": {
				if (val.type !== "number") break
				const err = validateNumberRange(mod, val.value)
				if (err) {
					errors.push(err)
					break
				}
				if (mod.offset < 0 || mod.offset + mod.size > patched.length) {
					errors.push(`"${mod.name}" offset 0x${mod.offset.toString(16)} is outside the file.`)
					break
				}
				const encoded = encodeInteger(parseInt(val.value.trim(), 10), mod.size, true, mod.littleEndian ?? true)
				replaceBytes(patched, mod.offset, encoded)
				break
			}

			case "multiNumber": {
				if (val.type !== "multiNumber") break
				const err = validateNumberRange(mod, val.value)
				if (err) {
					errors.push(err)
					break
				}
				const num = parseInt(val.value.trim(), 10)
				for (const site of mod.sites) {
					if (site.offset < 0 || site.offset + site.off.length > patched.length) {
						errors.push(`"${mod.name}" offset 0x${site.offset.toString(16)} is outside the file.`)
						continue
					}
					if (num === mod.defaultValue) {
						replaceBytes(patched, site.offset, site.off)
					} else {
						const mult = site.multiplier ?? 1
						const encoded = encodeInteger(num * mult, mod.size, mod.signed ?? false, mod.littleEndian ?? true)
						replaceBytes(patched, site.offset, site.onPrefix)
						replaceBytes(patched, site.offset + site.onPrefix.length, encoded)
						replaceBytes(patched, site.offset + site.onPrefix.length + mod.size, site.onSuffix)
					}
				}
				break
			}

			case "hex": {
				if (val.type !== "hex") break
				if (mod.offset < 0 || mod.offset + mod.off.length > patched.length) {
					errors.push(`"${mod.name}" offset 0x${mod.offset.toString(16)} is outside the file.`)
					break
				}
				if (val.mode === "default") {
					replaceBytes(patched, mod.offset, mod.off)
				} else {
					const cleaned = val.hex.replace(/\s+/g, "")
					if (!/^[0-9a-fA-F]+$/.test(cleaned)) {
						errors.push(`"${mod.name}" contains invalid hex characters.`)
						break
					}
					if (cleaned.length !== mod.off.length * 2) {
						errors.push(
							`"${mod.name}" must be exactly ${mod.off.length * 2} hex characters (${mod.off.length} bytes).`
						)
						break
					}
					replaceBytes(patched, mod.offset, hexToBytes(cleaned))
				}
				break
			}
		}
	}

	if (errors.length > 0) {
		return { ok: false, errors }
	}
	return { ok: true, patched }
}

export function downloadPatchedBinary(bytes: Uint8Array, filename: string): void {
	const copy = new Uint8Array(bytes.byteLength)
	copy.set(bytes)
	const blob = new Blob([copy.buffer], { type: "application/octet-stream" })
	const url = URL.createObjectURL(blob)
	const link = document.createElement("a")
	link.href = url
	link.download = filename
	link.style.display = "none"
	document.body.appendChild(link)
	link.click()
	document.body.removeChild(link)
	URL.revokeObjectURL(url)
}

export interface ContainerSessionState {
	fileName: string
	fileSize: number
	buffer: Uint8Array
	crackProofError?: string
	validations: PatcherValidationResult[]
	selectedPatcherIndex: number | null
	forcedLoad: boolean
	values: PatchModValue[]
	initialValues: PatchModValue[]
}

export function buildSessionForContainer(
	container: PatcherContainerDef,
	fileName: string,
	buffer: Uint8Array,
	validations: PatcherValidationResult[],
	crackProofError?: string
): ContainerSessionState {
	if (crackProofError) {
		return {
			fileName,
			fileSize: buffer.length,
			buffer,
			crackProofError,
			validations: [],
			selectedPatcherIndex: null,
			forcedLoad: false,
			values: [],
			initialValues: []
		}
	}

	const matchedIdx = validations.findIndex(v => v.isFullMatch)
	if (matchedIdx >= 0) {
		const initial = readPatchValues(container.patchers[matchedIdx], buffer)
		return {
			fileName,
			fileSize: buffer.length,
			buffer,
			validations,
			selectedPatcherIndex: matchedIdx,
			forcedLoad: false,
			values: initial.map(v => ({ ...v })),
			initialValues: initial
		}
	}

	return {
		fileName,
		fileSize: buffer.length,
		buffer,
		validations,
		selectedPatcherIndex: null,
		forcedLoad: false,
		values: [],
		initialValues: []
	}
}
