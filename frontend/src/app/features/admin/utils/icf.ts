import aesjs from "aes-js"

const ICF_KEY_HEX = "09ca5efd30c9aaef3804d0a7e3fa7120"
const ICF_IV_HEX = "b155c22c2e7f0491fa7f0fdc217aff90"
const ICF_BLOCK_SIZE = 0x40
const HEX = "0123456789abcdef"

let crcTable: Int32Array | null = null

export type EncodedEntry = Uint8Array | string

export function hexToBin(text: string) {
	const normalized = text.trim()
	if (normalized.length % 2 !== 0) {
		return null
	}

	const result = new Uint8Array(normalized.length >> 1)
	for (let i = 0; i < result.length; i++) {
		const value = Number.parseInt(normalized.slice(i * 2, i * 2 + 2), 16)
		if (Number.isNaN(value)) {
			return null
		}
		result[i] = value
	}
	return result
}

export function binToHex(bytes: Uint8Array) {
	let result = ""
	for (let i = 0; i < bytes.length; i++) {
		const value = bytes[i]
		result += HEX[value >> 4] + HEX[value & 0xf]
	}
	return result
}

function getIv() {
	return hexToBin(ICF_IV_HEX)!
}

function getKey() {
	return hexToBin(ICF_KEY_HEX)!
}

function dec2(value: number) {
	return value < 10 ? `0${value}` : String(value)
}

function dec4(value: number) {
	if (value < 10) return `000${value}`
	if (value < 100) return `00${value}`
	if (value < 1000) return `0${value}`
	return String(value)
}

export function xxdEncode(bytes: Uint8Array, offset = 0, newline = "\n") {
	let result = ""
	const chars = new Array<number>(16)

	for (let ptr = 0; ptr < bytes.length; ptr += 16) {
		let label = (offset + ptr).toString(16)
		while (label.length < 4) {
			label = `0${label}`
		}

		result += `0000${label}: `
		for (let i = 0; i < 16; i += 2) {
			const a = bytes[ptr + i] ?? 0
			const b = bytes[ptr + i + 1] ?? 0
			result += `${HEX[a >> 4]}${HEX[a & 0xf]}${HEX[b >> 4]}${HEX[b & 0xf]} `
			chars[i] = a >= 0x20 && a <= 0x7e ? a : 0x2e
			chars[i + 1] = b >= 0x20 && b <= 0x7e ? b : 0x2e
		}
		result += ` ${String.fromCharCode(...chars)}${newline}`
	}

	return result
}

export function xxdDecode(text: string) {
	const lines = text.split("\n")
	let hexits = ""

	for (const rawLine of lines) {
		const line = rawLine.trim()
		if (!line) {
			continue
		}

		const colon = line.indexOf(":")
		if (colon === -1) {
			return null
		}

		const hexSection = line.slice(colon + 1, -16).trim()
		let hexCount = 0

		for (const char of hexSection) {
			if (char === " ") {
				continue
			}
			hexits += char
			hexCount++
		}

		if (hexCount !== 32) {
			return null
		}
	}

	return hexToBin(hexits)
}

export function crc32(data: Uint8Array, seed = 0) {
	if (!crcTable) {
		crcTable = new Int32Array(256)
		for (let i = 0; i < 256; i++) {
			let value = i
			for (let j = 0; j < 8; j++) {
				value = (value & 1) !== 0 ? (value >>> 1) ^ 0xedb88320 : value >>> 1
			}
			crcTable[i] = value
		}
	}

	let crc = ~seed
	for (let i = 0; i < data.length; i++) {
		crc = crcTable[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
	}
	return ~crc
}

export async function decryptIcf(data: Uint8Array) {
	if (data.length % 16 !== 0) {
		return null
	}

	try {
		const aesCbc = new aesjs.ModeOfOperation.cbc(getKey(), getIv())
		return aesCbc.decrypt(data)
	} catch {
		return null
	}
}

export async function encryptIcf(data: Uint8Array) {
	if (data.length % 16 !== 0) {
		return null
	}

	try {
		const aesCbc = new aesjs.ModeOfOperation.cbc(getKey(), getIv())
		return aesCbc.encrypt(data)
	} catch {
		return null
	}
}

export function getIcfSanityError(data: Uint8Array | null) {
	if (!data) {
		return "Invalid input"
	}

	if (data.length < ICF_BLOCK_SIZE) {
		return "Bad length"
	}

	const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
	if (view.getInt32(4, true) !== data.length) {
		return "Bad length"
	}

	if (crc32(data.subarray(4)) !== view.getInt32(0, true)) {
		return "Bad CRC"
	}

	const sectionCount = view.getUint16(0x10, true)
	const numSections = data.length / ICF_BLOCK_SIZE
	if (sectionCount !== numSections - 1) {
		return "Bad section count"
	}

	let sectionCrc = 0
	for (let i = 1; i < numSections; i++) {
		const section = data.subarray(i * ICF_BLOCK_SIZE, (i + 1) * ICF_BLOCK_SIZE)
		if (section[0] !== 2 || section[1] !== 1) {
			continue
		}
		sectionCrc ^= crc32(section)
	}

	if (view.getInt32(0x20, true) !== sectionCrc) {
		return "Bad section CRC"
	}

	return null
}

function decodeVersion(values: Uint8Array, zeroPad = false) {
	const major = (values[3] << 8) | values[2]
	const majorText = zeroPad ? dec4(major) : String(major)
	return `${majorText}.${dec2(values[1])}.${dec2(values[0])}`
}

function encodeVersion(text: string, values: Uint8Array) {
	const parts = text.split(".")
	if (parts.length !== 3) {
		return false
	}

	const major = Number.parseInt(parts[0], 10)
	const minor = Number.parseInt(parts[1], 10)
	const build = Number.parseInt(parts[2], 10)
	if ([major, minor, build].some(Number.isNaN)) {
		return false
	}

	values[0] = build
	values[1] = minor
	values[2] = major & 0xff
	values[3] = major >> 8
	return true
}

function decodeTime(values: Uint8Array) {
	const year = (values[1] << 8) | values[0]
	return `${dec4(year)}${dec2(values[2])}${dec2(values[3])}${dec2(values[4])}${dec2(values[5])}${dec2(values[6])}`
}

function encodeTime(text: string, values: Uint8Array) {
	if (text.length !== 14) {
		return false
	}

	const year = Number.parseInt(text.slice(0, 4), 10)
	const month = Number.parseInt(text.slice(4, 6), 10)
	const day = Number.parseInt(text.slice(6, 8), 10)
	const hour = Number.parseInt(text.slice(8, 10), 10)
	const minute = Number.parseInt(text.slice(10, 12), 10)
	const second = Number.parseInt(text.slice(12, 14), 10)

	if ([year, month, day, hour, minute, second].some(Number.isNaN)) {
		return false
	}

	values[0] = year & 0xff
	values[1] = year >> 8
	values[2] = month
	values[3] = day
	values[4] = hour
	values[5] = minute
	values[6] = second
	return true
}

export function encodeIcfEntries(entries: string[], currentData: Uint8Array) {
	const data = new Uint8Array(entries.length * ICF_BLOCK_SIZE)
	const view = new DataView(data.buffer)
	const result: EncodedEntry[] = [data]

	const headerMatch = /^(\w{4})(\w{3})(\d)$/.exec(entries[0] ?? "")
	let gameId = "SXXX"
	let platformId = "AXX"
	let platformGeneration = -1

	if (headerMatch) {
		gameId = headerMatch[1]
		platformId = headerMatch[2]
		platformGeneration = Number.parseInt(headerMatch[3], 10)
	}

	let validCount = 0
	let systemVersion = new Uint8Array(4)
	let appPart = 0
	let appLastVersion = ""
	let appLastTime = new Uint8Array(8)
	const seenNames = new Set<string>()
	let patchNumber = 0x001

	for (let i = 1; i < entries.length; i++) {
		const entry = entries[i]
		const base = i * ICF_BLOCK_SIZE
		const section = data.subarray(base, base + ICF_BLOCK_SIZE)
		const sectionView = new DataView(section.buffer, section.byteOffset, section.byteLength)
		const version = section.subarray(0x20, 0x24)
		const time = section.subarray(0x24, 0x2c)
		const platformVersion = section.subarray(0x2c, 0x30)
		const baseVersion = section.subarray(0x30, 0x34)
		const baseTime = section.subarray(0x34, 0x3c)

		if (entry?.startsWith("!")) {
			const oldData = currentData.subarray(base, base + ICF_BLOCK_SIZE)
			result[i] = xxdEncode(oldData, base)
			continue
		}

		const matches = /^([A-Z]+)_([^_]+)_(\d+)_(\d+)(_[^_]+)?\.(\w+)$/.exec(entry ?? "")
		if (!matches) {
			result[i] = "Malformed entry filename"
			continue
		}

		const [, entryGameId, dataName, timestamp, partRaw, baseNameRaw, typeName] = matches
		const part = Number.parseInt(partRaw, 10)
		const baseName = baseNameRaw ? baseNameRaw.slice(1) : null

		if (seenNames.has(entry)) {
			result[i] = "Duplicate entry?"
			continue
		}
		seenNames.add(entry)

		sectionView.setUint16(0, 0x102, true)
		if (!encodeTime(timestamp, time)) {
			result[i] = "Malformed timestamp"
			continue
		}

		switch (typeName) {
			case "pack":
				sectionView.setUint32(4, 0, true)
				if (entryGameId !== platformId) {
					result[i] = `Platform ID mismatch: ${platformId} expected`
					continue
				}
				if (part !== 0 || baseName) {
					result[i] = "SYSTEM image may not be layered"
					continue
				}
				if (systemVersion.some(Boolean)) {
					result[i] = "Redundant SYSTEM image"
					continue
				}
				if (!encodeVersion(dataName, version)) {
					result[i] = "Malformed version"
					continue
				}
				systemVersion = version.slice()
				platformVersion.set(systemVersion)
				break
			case "app":
				sectionView.setUint32(4, 1, true)
				if (entryGameId !== gameId) {
					result[i] = `Game ID mismatch: ${gameId} expected`
					continue
				}
				if (part !== appPart) {
					result[i] = `APP index out of order: part ${appPart} expected`
					continue
				}
				if ((part === 0 && baseName) || (part !== 0 && baseName !== appLastVersion)) {
					result[i] = "APP base image mismatch"
					continue
				}
				if (!encodeVersion(dataName, version)) {
					result[i] = "Malformed version"
					continue
				}
				platformVersion.set(systemVersion)
				if (part > 0) {
					patchNumber += 0x100
					sectionView.setUint32(4, patchNumber, true)
					encodeVersion(baseName!, baseVersion)
					baseTime.set(appLastTime)
				}
				appPart++
				appLastVersion = dataName
				appLastTime = time.slice()
				break
			case "opt":
				sectionView.setUint32(4, 2, true)
				if (entryGameId !== gameId) {
					result[i] = `Game ID mismatch: ${gameId} expected`
					continue
				}
				if (part !== 0 || baseName) {
					result[i] = "OPT image may not be layered"
					continue
				}
				version[0] = dataName.charCodeAt(0) ?? 0
				version[1] = dataName.charCodeAt(1) ?? 0
				version[2] = dataName.charCodeAt(2) ?? 0
				version[3] = dataName.charCodeAt(3) ?? 0
				break
			default:
				result[i] = `Unknown file type: ${typeName}`
				continue
		}

		result[i] = section
		validCount++
	}

	if (validCount + 1 !== entries.length) {
		result[0] = "Invalid section(s) exists"
		return result
	}

	if (platformGeneration < 0) {
		result[0] = "Malformed header. Example: SDEZACA0"
		return result
	}

	view.setInt32(4, data.length, true)
	view.setUint16(0x10, validCount, true)

	const titleData = data.subarray(0x18, 0x20)
	titleData[0] = gameId.charCodeAt(0)
	titleData[1] = gameId.charCodeAt(1)
	titleData[2] = gameId.charCodeAt(2)
	titleData[3] = gameId.charCodeAt(3)
	titleData[4] = platformId.charCodeAt(0)
	titleData[5] = platformId.charCodeAt(1)
	titleData[6] = platformId.charCodeAt(2)
	titleData[7] = platformGeneration

	let sectionCrc = 0
	for (let i = 1; i < entries.length; i++) {
		sectionCrc ^= crc32(result[i] as Uint8Array)
	}

	view.setInt32(0x20, sectionCrc, true)
	view.setInt32(0, crc32(data.subarray(4)), true)
	result[0] = data.subarray(0, ICF_BLOCK_SIZE)
	return result
}

export function decodeIcfEntries(data: Uint8Array) {
	const entries: string[] = []
	const error = getIcfSanityError(data)
	let gameId = "SXXX"
	let platformId = "AXX"

	if (error) {
		entries[0] = `! ${error}`
	} else {
		const header = data.subarray(0x18, 0x20)
		gameId = String.fromCharCode(header[0], header[1], header[2], header[3])
		platformId = String.fromCharCode(header[4], header[5], header[6])
		entries[0] = `${gameId}${platformId}${header[7]}`
	}

	const numSections = data.length / ICF_BLOCK_SIZE
	let systemVersion: number | null = null
	let appPart = 0
	let appLastVersion = ""
	let appLastTime = ""
	const seenNames = new Set<string>()
	let patchNumber = 0x101

	for (let i = 1; i < numSections; i++) {
		const section = data.subarray(i * ICF_BLOCK_SIZE, (i + 1) * ICF_BLOCK_SIZE)
		const view = new DataView(section.buffer, section.byteOffset, section.byteLength)
		const magic = view.getUint16(0, true)
		const type = view.getUint32(4, true)
		const version = section.subarray(0x20, 0x24)
		const time = section.subarray(0x24, 0x2c)
		const platformVersion = view.getUint32(0x2c, true)
		const baseVersion = section.subarray(0x30, 0x34)
		const baseTime = section.subarray(0x34, 0x3c)

		if (magic !== 0x102) {
			entries[i] = "! Invalid Magic"
			continue
		}

		let prefix = ""
		let suffix = ""
		let dataName = ""
		let baseName = ""
		const timestamp = decodeTime(time)

		switch (type) {
			case 0:
				suffix = "0.pack"
				prefix = platformId
				dataName = decodeVersion(version, true)
				if (systemVersion !== null) {
					entries[i] = "! Redundant SYSTEM image"
					continue
				}
				systemVersion = platformVersion
				break
			case 1:
			case patchNumber:
				if (type === patchNumber) {
					patchNumber += 0x100
					appPart++
					dataName = decodeVersion(version)
					baseName = decodeVersion(baseVersion)
					if (baseName !== appLastVersion) {
						appLastVersion = dataName
						entries[i] = `! Unable to locate base APP ${baseName}`
						continue
					}
					appLastVersion = dataName
					const decodedBaseTime = decodeTime(baseTime)
					if (decodedBaseTime !== appLastTime) {
						appLastTime = timestamp
						entries[i] = "! Base APP timestamp mismatch"
						continue
					}
					appLastTime = timestamp
					suffix = `${appPart}_${baseName}.app`
				}

				dataName = decodeVersion(version)
				appLastVersion = dataName
				appLastTime = timestamp
				if (systemVersion !== null && platformVersion !== systemVersion) {
					entries[i] = "! SYSTEM version mismatch"
					continue
				}
				prefix = gameId
				if (!baseName) {
					if (appPart) {
						entries[i] = "! Redundant base APP"
						continue
					}
					suffix = "0.app"
				}
				break
			case 2:
				suffix = "0.opt"
				prefix = gameId
				dataName = String.fromCharCode(...Array.from(version))
				break
			default:
				entries[i] = `! Unknown Type: ${type.toString(16)}`
				continue
		}

		entries[i] = `${prefix}_${dataName}_${timestamp}_${suffix}`
		if (seenNames.has(entries[i])) {
			entries[i] = "! Duplicate entry?"
			continue
		}
		seenNames.add(entries[i])
	}

	return entries
}

export function inferIcfFilename(data: Uint8Array) {
	if (getIcfSanityError(data)) {
		return null
	}

	const header = data.subarray(0x18, 0x20)
	const gameId = String.fromCharCode(header[0], header[1], header[2], header[3])
	const platformId = String.fromCharCode(header[4], header[5], header[6])
	let romVersion = ""
	let dataVersion = ""
	let patchNumber = 0x101
	const numSections = data.length / ICF_BLOCK_SIZE

	for (let i = 1; i < numSections; i++) {
		const section = data.subarray(i * ICF_BLOCK_SIZE, (i + 1) * ICF_BLOCK_SIZE)
		const view = new DataView(section.buffer, section.byteOffset, section.byteLength)
		if (view.getUint16(0, true) !== 0x102) {
			continue
		}

		const type = view.getUint32(4, true)
		const version = section.subarray(0x20, 0x24)
		switch (type) {
			case 1:
			case patchNumber:
				if (type === patchNumber) {
					patchNumber += 0x100
				}
				romVersion = decodeVersion(version)
				break
			case 2: {
				const current = String.fromCharCode(...Array.from(version))
				if (current.localeCompare(dataVersion) > 0) {
					dataVersion = current
				}
				break
			}
		}
	}

	const raw = `${gameId}_${platformId}_${romVersion}${dataVersion ? `_${dataVersion}` : ""}`
	const sanitized = raw
		.replace(/[^A-Za-z0-9._-]/g, "_")
		.replace(/\.{2,}/g, "_")
		.replace(/^\.+|\.+$/g, "")
	return sanitized || "icf"
}
