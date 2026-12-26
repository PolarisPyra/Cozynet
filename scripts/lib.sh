# shellcheck shell=bash
# Shared by the setup scripts; source it, don't run it.

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
note() { printf '   %s\n' "$*"; }
warn() { printf '\033[33m!  %s\033[0m\n' "$*" >&2; }
die() { printf '\n\033[31mSTOPPED: %s\033[0m\n' "$*" >&2; exit 1; }

# With ASSUME_YES=1 (--yes) nothing is asked: every question takes its default.
ASSUME_YES=${ASSUME_YES:-0}
need_terminal() {
	[ "$ASSUME_YES" = 1 ] || { [ -t 0 ] && [ -t 1 ]; } || die "run this from a terminal (it asks questions), or pass --yes"
}

# ask VAR "Question" [default] [check]
# Sets VAR. If VAR is already set (VAR=... scripts/x.sh) it is used without
# asking. check is a function that gets the answer and prints what is wrong.
ask() { _ask 0 "$@"; }
# The same, without showing what is typed.
ask_secret() { _ask 1 "$@"; }
_ask() {
	local _secret=$1 _var=$2 _q=$3 _def=${4-} _check=${5:-true} _a _why
	if [ -n "${!_var+x}" ] || [ "$ASSUME_YES" = 1 ]; then
		_a=${!_var-}
		_a=${_a:-$_def}
		_why=$("$_check" "$_a") || die "$_var: ${_why:-not a valid value}"
		printf -v "$_var" %s "$_a"
		return
	fi
	while :; do
		if [ "$_secret" = 1 ]; then
			read -rsp "$_q: " _a
			echo
		else
			read -rp "$_q${_def:+ [$_def]}: " _a
		fi
		_a=${_a:-$_def}
		if _why=$("$_check" "$_a"); then break; fi
		warn "${_why:-not a valid value}"
	done
	printf -v "$_var" %s "$_a"
}

# ask_yes VAR "Question" yes|no    sets VAR to yes or no
ask_yes() {
	ask "$1" "$2 (yes/no)" "$3" is_yes_no
	case ${!1} in [yY]*) printf -v "$1" yes ;; *) printf -v "$1" no ;; esac
}

is_yes_no() { [[ $1 =~ ^([yY]([eE][sS])?|[nN][oO]?)$ ]] || { echo "answer yes or no"; return 1; }; }
is_ipv4() {
	local IFS=. o
	[[ $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "that is not an IPv4 address"; return 1; }
	for o in $1; do [ "$((10#$o))" -le 255 ] || { echo "that is not an IPv4 address"; return 1; }; done
}
# Games refuse 127.0.0.1 as their server.
is_server_ip() {
	is_ipv4 "$1" || return 1
	[[ $1 != 127.* && $1 != 0.* ]] || { echo "games can't use $1; give the address they reach the server at"; return 1; }
}
is_domain() {
	[[ $1 =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || { echo "give a domain like example.com, in lower case and without https://"; return 1; }
}
is_server_host() {
	is_server_ip "$1" >/dev/null 2>&1 || is_domain "$1" >/dev/null 2>&1 || {
		echo "give a public IPv4 address or a lowercase domain name like title.example.com"
		return 1
	}
}
is_country() { [[ $1 =~ ^(JPN|USA|HKG|SGP|KOR|TWN|CHN|AUS)$ ]] || { echo "one of JPN USA HKG SGP KOR TWN CHN AUS"; return 1; }; }
is_label() { [[ $1 =~ ^[A-Za-z0-9\ ._\'-]{1,60}$ ]] || { echo "1 to 60 letters, digits, spaces or . _ ' -"; return 1; }; }
# The pattern Diana accepts, with or without the hyphen.
is_keychip() {
	[[ $1 =~ ^A[0-9]{2}[A-Z]-?[0-9]{2}[A-HJ-NP-Z][0-9]{4}([0-9]{4})?$ ]] || { echo "a keychip looks like A69E-01A12345678"; return 1; }
}
is_keychip_or_empty() { [ -z "$1" ] || is_keychip "$1"; }
# No quotes, spaces, # or backslashes: these go into yaml, env files and SQL.
is_plain_or_empty() { [[ $1 =~ ^[A-Za-z0-9._~:/@%+=,!?*-]*$ ]] || { echo "use letters, digits and . _ ~ : / @ % + = , ! ? * - only"; return 1; }; }
is_password_or_empty() {
	[ -z "$1" ] || [ "${#1}" -ge 12 ] || { echo "at least 12 characters"; return 1; }
	is_plain_or_empty "$1"
}
is_dir_or_empty() { [ -z "$1" ] || [ -d "$1" ] || { echo "no folder at $1"; return 1; }; }
is_path_or_empty() { [ -z "$1" ] || [ -e "$1" ] || { echo "nothing at $1"; return 1; }; }

# yaml_get FILE SECTION KEY: a value two levels deep, without its quotes.
yaml_get() {
	awk -v s="$2" -v k="$3" '
		/^[^ #]/ { on = ($0 ~ "^" s ":") }
		on && $0 ~ "^  " k ":" {
			sub("^  " k ":[ \t]*", "")
			if (/^"/) { sub(/^"/, ""); sub(/".*$/, "") } else sub(/[ \t]*(#.*)?$/, "")
			print; exit
		}' "$1"
}

# yaml_set FILE SECTION KEY VALUE: VALUE is written as given (quote strings
# yourself). Keeps the comment after it. Fails if the key isn't there.
yaml_set() {
	local tmp
	tmp=$(mktemp)
	# Through the environment: awk -v would eat backslashes, and ps would show it.
	YAML_VALUE=$4 awk -v s="$2" -v k="$3" '
		/^[^ #]/ { on = ($0 ~ "^" s ":") }
		on && !done && $0 ~ "^  " k ":" {
			rest = ""
			line = $0
			sub("^  " k ":[ \t]*", "", line)
			if (line ~ /^"/) { sub(/^"[^"]*"/, "", line); rest = line }
			else if (match(line, /[ \t]+#/)) rest = substr(line, RSTART)
			print "  " k ": " ENVIRON["YAML_VALUE"] rest
			done = 1
			next
		}
		{ print }
		END { exit !done }' "$1" >"$tmp" || { rm -f "$tmp"; die "$1 has no $2.$3"; }
	cat "$tmp" >"$1"
	rm -f "$tmp"
}

# The ssh name of your server: $HOST, or the one saved in this clone, or asked
# once and saved (git config cozynet.host).
server_host() {
	local saved
	saved=$(git config --local cozynet.host || true)
	if [ -z "${HOST:-}" ]; then
		if [ -n "$saved" ]; then HOST=$saved; else
			unset HOST
			ask HOST "ssh name of the server (an alias from ~/.ssh/config, or user@address)" "" is_ssh_host
		fi
	fi
	is_ssh_host "$HOST" || die "HOST is not an ssh name: $HOST"
	[ -n "$saved" ] || git config --local cozynet.host "$HOST"
}
is_ssh_host() { [[ $1 =~ ^[A-Za-z0-9_][A-Za-z0-9_.@-]*$ ]] || { echo "give a name like vps or you@203.0.113.10"; return 1; }; }
