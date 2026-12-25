const CDN = env.CDN_URL
export const turnstile = env.TURNSTILE_SITE_KEY

// Where diana-read uploads each game's pictures (cdn.paths in Diana's core.yaml)
export const ASSETS = {
	chunithm: `${CDN}/chunithm/assets`,
	ongeki: `${CDN}/ongeki/assets`,
	maimai: `${CDN}/maimai/assets`,
	idac: `${CDN}/idac/assets`
}
