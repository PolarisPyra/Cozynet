#!/usr/bin/env bash
# Diana / Cozynet master installation, deployment, and operations script.
#
# Single authoritative script for both local/VPS execution (installed as
# /usr/local/sbin/diana-deploy) and remote administration over SSH.
#
# Usage:
#   ./deploy.sh [backend|frontend|both] [--no-announce] [-m MSG]
#                                              Full ship flow: detect changes, commit/push, sync if needed, deploy, announce
#   ./deploy.sh [global options] <command> ... Run a specific subcommand
#
# Global options:
#   --host <alias|user@ip>   Target VPS over SSH (default: $HOST or git config cozynet.host)
#   --local                  Force local execution on this machine
#   -y, --yes                Non-interactive mode (accept defaults / authorize prompts)
#   -h, --help               Show this help
#
# Commands:
#   menu                                       Interactive operations menu (TTY)
#   install [--yes]                            Fresh Ubuntu/Debian VPS install or in-place update
#   harden [--yes]                             Harden OS, SSH, ufw defaults, unattended-upgrades, and Tailscale
#   sync                                       Sync /usr/local/sbin/diana-deploy, units, sudoers, and nginx to VPS
#   deploy [backend|frontend|both] [--no-announce]
#                                              Build, upload, atomically deploy, and publish release (alias: update)
#   announce [tag] [--dry-run] [--force]       Create GitHub release (YY.M.N) and post to Discord (or re-post tag)
#   versions [backend|frontend|both]           Show installed and active releases
#   rollback [backend|frontend|both]           Roll back to the previous release with health check
#   service <start|stop|restart|reload|status> [diana|cozynet|nginx|postgresql|all]
#                                              Manage systemd services
#   config <show|validate|https|cloudflare-ips|discord>
#                                              Inspect/validate config, manage HTTPS certs, Cloudflare IPs, or Discord webhook
#   logs [target] [--list] [--lines N] [--no-follow]
#                                              Inspect logs (interactive picker if omitted; supports systemd units,
#                                              any /opt/diana/logs/*.log, and any /var/log/nginx/*.log)
#   health                                     Full health & drift check (alias: doctor)
#   backup                                     Run verified pg_dump backup (used by diana-backup.service)
#   release <backend|frontend> <install <tgz> <id> [keep]|rollback|status>
#                                              Atomic root release engine (used by deploy/rollback/versions)
#   uninstall [--keep-data] [--yes]            Uninstall Diana/Cozynet (with optional data preservation)
#   help                                       Show this help
#
# Exit codes:
#   0  Success
#   1  General runtime failure
#   2  Invalid usage, arguments, or configuration validation failure
#   3  Missing prerequisite, unsupported environment, or insufficient permissions
#   4  Health check or deployment verification failure
set -euo pipefail

readonly EX_OK=0
readonly EX_ERR=1
readonly EX_USAGE=2
readonly EX_ENV=3
readonly EX_HEALTH=4

readonly INSTALLED_BIN=/usr/local/sbin/diana-deploy
readonly ALL_GAMES="chuni ongeki mai2 cardmaker popn idac"

SCRIPT_PATH=$(readlink -f "$0")
ASSUME_YES=${ASSUME_YES:-0}
TARGET_HOST=${HOST:-}
FORCE_LOCAL=0

if [ -t 0 ] && [ -t 1 ]; then
	stty icrnl icanon echo 2>/dev/null || true
fi

# --- cleanup & logging ----------------------------------------------------

CLEANUP_STACK=()
_run_cleanups() {
	local i
	for (( i=${#CLEANUP_STACK[@]}-1; i>=0; i-- )); do
		eval "${CLEANUP_STACK[$i]}" >/dev/null 2>&1 || true
	done
}
trap _run_cleanups EXIT

register_cleanup() { CLEANUP_STACK+=("$1"); }

usage() {
	awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$SCRIPT_PATH"
}

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
note() { printf '   %s\n' "$*"; }
info() { printf '  \033[36mINFO\033[0m %s\n' "$*"; }
ok()   { printf '  \033[32mOK\033[0m   %s\n' "$*"; }
warn() { printf '\033[33m!  %s\033[0m\n' "$*" >&2; }
fail() { printf '  \033[31mFAIL\033[0m %s\n' "$*" >&2; }
die()  {
	local code=$EX_ERR
	if [[ ${1:-} =~ ^[0-9]+$ ]]; then code=$1; shift; fi
	printf '\n\033[31mERROR: %s\033[0m\n' "$*" >&2
	exit "$code"
}

# --- input, validation & YAML helpers -------------------------------------

trim_input() {
	local v=${1%$'\r'}
	v=${v#"${v%%[![:space:]]*}"}
	v=${v%"${v##*[![:space:]]}"}
	printf '%s' "$v"
}

need_terminal() {
	[ "$ASSUME_YES" = 1 ] || { [ -t 0 ] && [ -t 1 ]; } ||
		die "$EX_ENV" "run from an interactive terminal or pass --yes"
}

ask()        { _ask 0 "$@"; }
ask_secret() { _ask 1 "$@"; }
_ask() {
	local secret=$1 var=$2 q=$3 def=${4-} check=${5:-true} a why
	if [ -n "${!var+x}" ] || [ "$ASSUME_YES" = 1 ]; then
		a=$(trim_input "${!var-}")
		a=${a:-$def}
		why=$("$check" "$a") || die "$EX_USAGE" "$var: ${why:-invalid value}"
		printf -v "$var" %s "$a"
		return
	fi
	while :; do
		if [ "$secret" = 1 ]; then
			read -r -s -p "$q: " a
			echo
		else
			read -er -p "$q${def:+ [$def]}: " a
		fi
		a=$(trim_input "$a")
		a=${a:-$def}
		if why=$("$check" "$a"); then break; fi
		warn "${why:-invalid value}"
	done
	printf -v "$var" %s "$a"
}

ask_yes() {
	ask "$1" "$2 (yes/no)" "$3" is_yes_no
	case ${!1} in [yY]*) printf -v "$1" yes ;; *) printf -v "$1" no ;; esac
}

is_yes_no() { [[ $1 =~ ^([yY]([eE][sS])?|[nN][oO]?)$ ]] || { echo "answer yes or no"; return 1; }; }
is_ipv4() {
	local IFS=. o
	[[ $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] || { echo "not an IPv4 address"; return 1; }
	for o in $1; do [ "$((10#$o))" -le 255 ] || { echo "not an IPv4 address"; return 1; }; done
}
is_server_ip() {
	is_ipv4 "$1" || return 1
	[[ $1 != 127.* && $1 != 0.* ]] || { echo "games cannot connect to $1; use the reachable server IP"; return 1; }
}
is_domain() {
	[[ $1 =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || { echo "give a lowercase domain like example.com without https://"; return 1; }
}
is_email() {
	[[ $1 =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || { echo "give a valid email address"; return 1; }
}
is_country() { [[ $1 =~ ^(JPN|USA|HKG|SGP|KOR|TWN|CHN|AUS)$ ]] || { echo "one of JPN USA HKG SGP KOR TWN CHN AUS"; return 1; }; }
is_label() { [[ $1 =~ ^[A-Za-z0-9\ ._\'-]{1,60}$ ]] || { echo "1 to 60 letters, digits, spaces, or . _ ' -"; return 1; }; }
is_keychip() { [[ $1 =~ ^A[0-9]{2}[A-Z]-?[0-9]{2}[A-HJ-NP-Z][0-9]{4}([0-9]{4})?$ ]] || { echo "looks like A69E-01A12345678"; return 1; }; }
is_keychip_or_empty() { [ -z "$1" ] || is_keychip "$1"; }
is_plain_or_empty() { [[ $1 =~ ^[A-Za-z0-9._~:/@%+=,!?*-]*$ ]] || { echo "use letters, digits, and . _ ~ : / @ % + = , ! ? * - only"; return 1; }; }
is_password_or_empty() {
	[ -z "$1" ] || [ "${#1}" -ge 12 ] || { echo "at least 12 characters"; return 1; }
	is_plain_or_empty "$1"
}
is_path_or_empty() { [ -z "$1" ] || [ -e "$1" ] || { echo "nothing at $1"; return 1; }; }
is_ssh_host() { [[ $1 =~ ^[A-Za-z0-9_][A-Za-z0-9_.@-]*$ ]] || { echo "give an SSH alias or user@host"; return 1; }; }

yaml_get() {
	awk -v s="$2" -v k="$3" '
		/^[^ #]/ { on = ($0 ~ "^" s ":") }
		on && $0 ~ "^  " k ":" {
			sub("^  " k ":[ \t]*", "")
			if (/^"/) { sub(/^"/, ""); sub(/".*$/, "") } else sub(/[ \t]*(#.*)?$/, "")
			print; exit
		}' "$1"
}

yaml_set() {
	local file=$1 sec=$2 key=$3 val=$4 tmp
	tmp=$(mktemp)
	YAML_VALUE=$val awk -v s="$sec" -v k="$key" '
		/^[^ #]/ { on = ($0 ~ "^" s ":") }
		on && !done && $0 ~ "^  " k ":" {
			rest = ""; line = $0
			sub("^  " k ":[ \t]*", "", line)
			if (line ~ /^"/) { sub(/^"[^"]*"/, "", line); rest = line }
			else if (match(line, /[ \t]+#/)) rest = substr(line, RSTART)
			print "  " k ": " ENVIRON["YAML_VALUE"] rest
			done = 1; next
		}
		{ print }
		END { exit !done }' "$file" >"$tmp" || { rm -f "$tmp"; die "$EX_ERR" "$file has no $sec.$key"; }
	cat "$tmp" >"$file"
	rm -f "$tmp"
}

# --- context, SSH & repo resolution ---------------------------------------

repo_root() {
	local dir
	dir=$(cd "$(dirname "$SCRIPT_PATH")" 2>/dev/null && pwd || true)
	if [ -f "$dir/backend/go.mod" ] && [ -f "$dir/frontend/package.json" ]; then
		printf '%s\n' "$dir"
		return 0
	fi
	if [ -f "$PWD/backend/go.mod" ] && [ -f "$PWD/frontend/package.json" ]; then
		printf '%s\n' "$PWD"
		return 0
	fi
	die "$EX_ENV" "this command must be run from a Diana repository checkout"
}

is_vps_local() {
	[ "$FORCE_LOCAL" = 1 ] && return 0
	[ -z "$TARGET_HOST" ] && [ -e /opt/diana/config/core.yaml ] && [ -d /run/systemd/system ]
}

resolve_host() {
	if [ -n "$TARGET_HOST" ]; then
		is_ssh_host "$TARGET_HOST" >/dev/null || die "$EX_USAGE" "invalid SSH host: $TARGET_HOST"
		return 0
	fi
	local saved=""
	if command -v git >/dev/null 2>&1; then
		saved=$(git config --local cozynet.host 2>/dev/null || true)
	fi
	if [ -n "$saved" ]; then
		TARGET_HOST=$saved
	else
		need_terminal
		unset TARGET_HOST
		ask TARGET_HOST "SSH host alias (from ~/.ssh/config) or user@address" "" is_ssh_host
		if command -v git >/dev/null 2>&1 && git rev-parse --git-dir >/dev/null 2>&1; then
			git config --local cozynet.host "$TARGET_HOST"
		fi
	fi
	is_ssh_host "$TARGET_HOST" >/dev/null || die "$EX_USAGE" "invalid SSH host: $TARGET_HOST"
}

ssh_run()   { ssh -o StrictHostKeyChecking=yes -o ConnectTimeout=15 "$@"; }
ssh_batch() { ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 "$@"; }
ssh_tty()   { ssh -t -o StrictHostKeyChecking=yes -o ConnectTimeout=15 "$@"; }
scp_run()   { scp -q -o StrictHostKeyChecking=yes -o ConnectTimeout=15 "$@"; }

ensure_root_local() {
	local subcmd=$1; shift
	[ "$(id -u)" = 0 ] && return 0
	command -v sudo >/dev/null 2>&1 || die "$EX_ENV" "run as root or install sudo"
	local env_args=() v
	for v in PUBLIC_IP SERVER_NAME DB_PASSWORD AIMEDB_KEY CERT_DIR GAMES IDAC_DATA \
		REGISTERED_ONLY ADD_CABINET ARCADE_NAME KEYCHIP COUNTRY WEBSITE DOMAIN \
		CLOUDFLARE TLS_CERT TLS_KEY TURNSTILE_SITE_KEY TURNSTILE_SECRET_KEY \
		CDN_URL FIREWALL ASSUME_YES PUBLIC_HTTPS_TITLE BACKUP_DIR KEEP_DAYS \
		BACKUP_REMOTE PGDATABASE ADMIN_USER SSH_PORT ENABLE_UPGRADES \
		ENABLE_TAILSCALE CLOSE_PUBLIC_SSH LOCK_ROOT SSH_PUBKEY; do
		[ -n "${!v+x}" ] && env_args+=("$v=${!v}")
	done
	note "Requesting sudo privileges..."
	local prefix=(sudo)
	[ "${#env_args[@]}" -gt 0 ] && prefix=(sudo env "${env_args[@]}")
	exec "${prefix[@]}" "$SCRIPT_PATH" --local "$subcmd" "$@"
}

check_tls_host() {
	local host=$1 label=$2 out not_after exp_epoch now_epoch days
	if ! out=$(echo | openssl s_client -servername "$host" -connect "$host:443" -tls1_2 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null); then
		fail "$label ($host): TLS 1.2 handshake failed"
		return 1
	fi
	not_after=${out#notAfter=}
	exp_epoch=$(date -u -d "$not_after" +%s 2>/dev/null || echo 0)
	now_epoch=$(date -u +%s)
	days=$(( (exp_epoch - now_epoch) / 86400 ))
	if [ "$days" -lt 14 ]; then
		warn "$label ($host): TLS cert expires in ${days}d ($not_after)"
	else
		ok "$label ($host): TLS 1.2+ valid (${days}d left)"
	fi
}

check_udp_echo() {
	local host=$1 port reply attempt
	for port in 20001 20002; do
		local got=0
		for attempt in 1 2 3; do
			reply=""
			if exec 3<>"/dev/udp/$host/$port" 2>/dev/null; then
				printf 'p' >&3 2>/dev/null || true
				IFS= read -r -t 2 -n 1 reply <&3 2>/dev/null || true
				exec 3>&- 3<&- 2>/dev/null || true
			fi
			if [ "$reply" = "p" ]; then got=1; break; fi
		done
		[ "$got" = 1 ] || return 1
	done
	return 0
}

# --- atomic root release engine (server-side) -----------------------------

_release_current() {
	local target=$1
	if [ "$target" = backend ]; then
		[ -L /opt/diana/bin ] && basename "$(dirname "$(readlink -f /opt/diana/bin)")" || true
	else
		[ -L /opt/cozynet/current ] && basename "$(readlink -f /opt/cozynet/current)" || true
	fi
}

_release_switch() {
	local target=$1 rel=$2 d
	if [ "$target" = backend ]; then
		for d in bin data; do
			ln -sfn "/opt/diana/releases/$rel/$d" "/opt/diana/$d.new"
			mv -T "/opt/diana/$d.new" "/opt/diana/$d"
		done
	else
		ln -sfn "releases/$rel" /opt/cozynet/current.new
		mv -T /opt/cozynet/current.new /opt/cozynet/current
	fi
}

_release_healthy() {
	local target=$1 svc url want i code
	if [ "$target" = backend ]; then
		svc=diana; url=http://127.0.0.1/; want=200
	else
		svc=cozynet; url=http://127.0.0.1:3000/api/; want=401
	fi
	systemctl restart "$svc"
	for i in $(seq 1 30); do
		sleep 0.5
		systemctl is-active --quiet "$svc" || continue
		code=$(curl -s -o /dev/null -w '%{http_code}' "$url" || true)
		[ "$code" = "$want" ] && return 0
	done
	return 1
}

_release_put_back() {
	local target=$1 prev=$2
	echo "Putting back $target release $prev" >&2
	_release_switch "$target" "$prev"
	if _release_healthy "$target"; then
		echo "$target is running $prev again" >&2
	else
		echo "$target did not come up on $prev either" >&2
	fi
}

cmd_release() {
	[ "$(id -u)" = 0 ] || die "$EX_ENV" "release must be run as root"
	local target=${1:-} action=${2:-}
	[[ $target == backend || $target == frontend ]] ||
		die "$EX_USAGE" "usage: deploy.sh release <backend|frontend> <install <tarball> <id> [keep]|rollback|status>"

	local base releases svc
	if [ "$target" = backend ]; then
		base=/opt/diana; releases=$base/releases; svc=diana
	else
		base=/opt/cozynet; releases=$base/releases; svc=cozynet
	fi

	case $action in
	status)
		[ $# -eq 2 ] || die "$EX_USAGE" "unexpected arguments for release status"
		echo "current: $(_release_current "$target")"
		[ -d "$releases" ] && ls -1 "$releases" | sort || true
		return 0
		;;
	rollback)
		[ $# -eq 2 ] || die "$EX_USAGE" "unexpected arguments for release rollback"
		local cur prev
		cur=$(_release_current "$target")
		[ -n "$cur" ] || die "$EX_ERR" "no $target release installed"
		prev=$(ls -1 "$releases" | sort | grep -B1 -x "$cur" | head -n1)
		[ -n "$prev" ] && [ "$prev" != "$cur" ] || die "$EX_ERR" "no $target release before $cur"
		echo "Rolling back $target: $cur -> $prev"
		_release_switch "$target" "$prev"
		_release_healthy "$target" || die "$EX_HEALTH" "$svc did not come up on $prev"
		echo "OK: $svc running $prev"
		return 0
		;;
	install)
		[ $# -ge 4 ] && [ $# -le 5 ] ||
			die "$EX_USAGE" "usage: deploy.sh release $target install <tarball> <release-id> [keep]"
		;;
	*)
		die "$EX_USAGE" "usage: deploy.sh release <backend|frontend> <install <tarball> <id> [keep]|rollback|status>"
		;;
	esac

	local tarball=$3 rel=$4 keep=${5:-5}
	[[ $rel =~ ^[0-9]{8}-[0-9]{6}-[0-9a-f]{7,40}$ ]] || die "$EX_USAGE" "bad release id: $rel"
	[[ $keep =~ ^[1-9][0-9]?$ ]] || die "$EX_USAGE" "bad keep count: $keep"
	[[ $tarball == /tmp/* ]] && [[ ! $tarball =~ (^|/)\.\.(/|$) ]] || die "$EX_USAGE" "tarball must be under /tmp without .."
	[ -f "$tarball" ] && [ ! -L "$tarball" ] || die "$EX_ERR" "no regular file at $tarball"

	local caller owner stage staged staged_owner
	caller=${SUDO_USER:-root}
	owner=$(stat -c %U "$tarball")
	[ "$owner" = "$caller" ] || die "$EX_ENV" "tarball owned by $owner, expected $caller"
	[ ! -e "$releases/$rel" ] || die "$EX_ERR" "release $rel already exists"

	# Copy tarball into a root-only staging dir before inspection to prevent TOCTOU swaps.
	stage=$(mktemp -d "$base/.stage.XXXXXX")
	chown root:root "$stage"
	chmod 700 "$stage"
	register_cleanup "rm -rf -- $(printf %q "$stage")"

	staged="$stage/release.tgz"
	cp --no-dereference --preserve=ownership -- "$tarball" "$staged"
	[ -f "$staged" ] && [ ! -L "$staged" ] || die "$EX_ERR" "staged tarball is not a regular file"
	staged_owner=$(stat -c %U "$staged")
	[ "$staged_owner" = "$caller" ] || die "$EX_ENV" "staged tarball owned by $staged_owner, expected $caller"
	chown root:root "$staged"
	chmod 600 "$staged"

	local long names bad f
	long=$(tar --force-local -tvzf "$staged") || die "$EX_USAGE" "cannot read tarball $tarball"
	names=$(tar --force-local -tzf "$staged")
	bad=$(awk '$1 !~ /^[-d]/' <<<"$long")
	[ -z "$bad" ] || die "$EX_USAGE" "tarball contains links or special files: $(head -n3 <<<"$bad")"
	if grep -Eq '(^|/)\.\.(/|$)' <<<"$names"; then die "$EX_USAGE" "tarball contains .. path"; fi

	if [ "$target" = backend ]; then
		bad=$(grep -Ev '^(bin/(diana|diana-db|diana-read)|data(/.*)?)$' <<<"$names" || true)
		[ -z "$bad" ] || die "$EX_USAGE" "unexpected paths in backend tarball: $(head -n3 <<<"$bad")"
		for f in bin/diana bin/diana-db bin/diana-read; do
			grep -qx "$f" <<<"$names" || die "$EX_USAGE" "backend tarball missing $f"
		done
	else
		bad=$(grep -Ev '^((dist|build|node_modules)(/.*)?|package\.json|pnpm-lock\.yaml)$' <<<"$names" || true)
		[ -z "$bad" ] || die "$EX_USAGE" "unexpected paths in frontend tarball: $(head -n3 <<<"$bad")"
		for f in build/server.js dist/index.html package.json; do
			grep -qx "$f" <<<"$names" || die "$EX_USAGE" "frontend tarball missing $f"
		done
	fi

	local cur
	cur=$(_release_current "$target")
	echo "Unpacking $target $rel"
	if [ "$target" = backend ]; then
		install -d -m 755 "$releases/$rel"
		tar --force-local -xzf "$staged" --no-same-owner --no-same-permissions -C "$releases/$rel"
		rm -f -- "$tarball"
		chown -R root:root "$releases/$rel"
		chmod -R u+rwX,go+rX,go-w "$releases/$rel"
		chmod 755 "$releases/$rel"/bin/*

		echo "Backing up database"
		if ! systemctl start diana-backup.service; then
			journalctl -u diana-backup.service -n 20 --no-pager >&2 || true
			rm -rf -- "${releases:?}/$rel"
			die "$EX_ERR" "database backup failed; nothing changed"
		fi
		journalctl -u diana-backup.service -n 5 --no-pager -o cat 2>/dev/null | grep '^wrote' | tail -n1 || true

		echo "Switching ${cur:-none} -> $rel"
		_release_switch backend "$rel"
		echo "Applying migrations"
		if ! runuser -u diana -- /opt/diana/bin/diana-db -c /opt/diana/config migrate; then
			echo "migrate failed" >&2
			[ -n "$cur" ] && _release_switch backend "$cur"
			rm -rf -- "${releases:?}/$rel"
			die "$EX_HEALTH" "migrations failed; restored ${cur:-none} and removed $rel"
		fi
		runuser -u diana -- /opt/diana/bin/diana-db -c /opt/diana/config version
	else
		install -d -o root -g cozynet -m 755 "$releases/$rel"
		tar --force-local -xzf "$staged" --no-same-owner --no-same-permissions -C "$releases/$rel"
		rm -f -- "$tarball"
		chown -R root:cozynet "$releases/$rel"
		chmod -R u=rwX,g=rX,o= "$releases/$rel"
		chmod 755 "$releases/$rel"
		chmod -R a+rX "$releases/$rel/dist"
		echo "Switching ${cur:-none} -> $rel"
		_release_switch frontend "$rel"
	fi

	if _release_healthy "$target"; then
		echo "OK: $svc running $rel"
	else
		echo "$svc did not come up on $rel. Last log lines:" >&2
		journalctl -u "$svc" -n 30 --no-pager >&2 || true
		if [ -n "$cur" ]; then
			_release_put_back "$target" "$cur"
		else
			[ "$target" = frontend ] && rm -f /opt/cozynet/current || rm -f /opt/diana/bin /opt/diana/data
			systemctl stop "$svc" || true
		fi
		rm -rf -- "${releases:?}/$rel"
		die "$EX_HEALTH" "$svc health check failed; rolled back and removed $rel"
	fi

	local old
	{ ls -1 "$releases" | sort -r | tail -n +$((keep + 1)) | grep -vx "$rel" || true; } | while read -r old; do
		rm -rf -- "${releases:?}/$old"
		echo "removed old release $old"
	done
}

# --- database backup (server-side or remote) ------------------------------

cmd_backup() {
	if ! is_vps_local && [ "$(id -un)" != postgres ]; then
		resolve_host
		step "Running database backup on $TARGET_HOST"
		ssh_tty "$TARGET_HOST" "sudo systemctl start diana-backup.service && sudo journalctl -u diana-backup.service -n 10 --no-pager -o cat"
		return 0
	fi

	local backup_dir=${BACKUP_DIR:-/var/backups/diana}
	local keep_days=${KEEP_DAYS:-14}
	local pgdb=${PGDATABASE:-aime}
	export PGDATABASE=$pgdb

	umask 077
	mkdir -p "$backup_dir"
	local stamp out tmp
	stamp=$(date +%Y%m%d-%H%M%S)
	out="$backup_dir/$pgdb-$stamp.dump"
	tmp="$out.partial"
	register_cleanup "rm -f -- $(printf %q "$tmp")"

	if [ "$(id -un)" = postgres ]; then
		pg_dump --format=custom --compress=6 --file="$tmp"
		pg_restore --list "$tmp" >/dev/null
	else
		ensure_root_local backup "$@"
		runuser -u postgres -- pg_dump --format=custom --compress=6 -d "$pgdb" --file="$tmp"
		runuser -u postgres -- pg_restore --list "$tmp" >/dev/null
		chown postgres:postgres "$tmp"
	fi

	mv -f "$tmp" "$out"
	echo "wrote $out ($(wc -c <"$out") bytes)"
	find "$backup_dir" -maxdepth 1 -name "$pgdb-*.dump" -mtime +"$keep_days" -print -delete

	if [ -n "${BACKUP_REMOTE:-}" ]; then
		rsync -a "$out" "$BACKUP_REMOTE/"
		echo "copied to $BACKUP_REMOTE"
	fi
}

# --- Cloudflare IP sync (server-side or remote) ---------------------------

cmd_cloudflare_ips() {
	if ! is_vps_local; then
		resolve_host
		step "Refreshing Cloudflare IP ranges on $TARGET_HOST"
		ssh_tty "$TARGET_HOST" "sudo $INSTALLED_BIN --local config cloudflare-ips"
		return 0
	fi
	ensure_root_local config cloudflare-ips

	local v4_raw v6_raw v4_re v6_re r
	v4_raw=$(curl -fsS --max-time 15 https://www.cloudflare.com/ips-v4) || die "$EX_ERR" "failed to fetch Cloudflare IPv4 list"
	v6_raw=$(curl -fsS --max-time 15 https://www.cloudflare.com/ips-v6) || die "$EX_ERR" "failed to fetch Cloudflare IPv6 list"
	v4_re='^([0-9]{1,3}\.){3}[0-9]{1,3}/([0-9]|[1-2][0-9]|3[0-2])$'
	v6_re='^[0-9a-fA-F:]+/([0-9]|[1-9][0-9]|1[01][0-9]|12[0-8])$'

	local v4_ranges=() v6_ranges=()
	while IFS= read -r r; do
		r=${r%$'\r'}; [ -n "$r" ] || continue
		[[ $r =~ $v4_re ]] || die "$EX_USAGE" "invalid IPv4 CIDR from Cloudflare: $r"
		v4_ranges+=("$r")
	done <<<"$v4_raw"
	while IFS= read -r r; do
		r=${r%$'\r'}; [ -n "$r" ] || continue
		[[ $r =~ $v6_re ]] || die "$EX_USAGE" "invalid IPv6 CIDR from Cloudflare: $r"
		v6_ranges+=("$r")
	done <<<"$v6_raw"
	(( ${#v4_ranges[@]} > 0 && ${#v6_ranges[@]} > 0 )) || die "$EX_ERR" "empty Cloudflare CIDR list"

	local conf=/etc/nginx/conf.d/cloudflare-realip.conf
	local allow_conf=/etc/nginx/snippets/cloudflare-only.conf
	mkdir -p /etc/nginx/snippets /etc/nginx/conf.d
	local backup="" allow_backup=""
	[ -f "$conf" ] && { backup=$(mktemp "${conf}.bak.XXXXXX"); cp -p -- "$conf" "$backup"; }
	[ -f "$allow_conf" ] && { allow_backup=$(mktemp "${allow_conf}.bak.XXXXXX"); cp -p -- "$allow_conf" "$allow_backup"; }
	register_cleanup "rm -f -- $(printf %q "$conf.new") $(printf %q "$allow_conf.new") ${backup:+$(printf %q "$backup")} ${allow_backup:+$(printf %q "$allow_backup")}"

	{
		echo "# Generated by diana-deploy on $(date -u +%F)"
		for r in "${v4_ranges[@]}" "${v6_ranges[@]}"; do printf 'set_real_ip_from %s;\n' "$r"; done
		echo "real_ip_header CF-Connecting-IP;"
		echo ""
		echo 'geo $realip_remote_addr $is_cloudflare_ip {'
		echo "    default 0;"
		echo "    127.0.0.1/32 1;"
		echo "    ::1/128 1;"
		for r in "${v4_ranges[@]}" "${v6_ranges[@]}"; do printf '    %s 1;\n' "$r"; done
		echo "}"
	} >"$conf.new"

	{
		echo "# Generated by diana-deploy on $(date -u +%F)"
		echo 'if ($is_cloudflare_ip = 0) {'
		echo "    return 403;"
		echo "}"
	} >"$allow_conf.new"

	mv -f -- "$conf.new" "$conf"
	mv -f -- "$allow_conf.new" "$allow_conf"

	if ! nginx -t; then
		[ -n "$backup" ] && [ -f "$backup" ] && mv -f -- "$backup" "$conf" || rm -f -- "$conf"
		[ -n "$allow_backup" ] && [ -f "$allow_backup" ] && mv -f -- "$allow_backup" "$allow_conf" || rm -f -- "$allow_conf"
		die "$EX_HEALTH" "nginx -t failed; restored previous Cloudflare configs"
	fi
	rm -f -- "${backup:-}" "${allow_backup:-}"
	systemctl is-active --quiet nginx && systemctl reload nginx

	local total=$(( ${#v4_ranges[@]} + ${#v6_ranges[@]} ))
	if [ "${PUBLIC_HTTPS_TITLE:-0}" = 1 ] || [ -e /etc/nginx/sites-enabled/diana-title.conf ]; then
		if command -v ufw >/dev/null 2>&1; then
			ufw allow 443/tcp comment diana-title-https >/dev/null
			local cf_nums=() line i
			while IFS= read -r line; do
				[[ $line =~ ^\[[[:space:]]*([0-9]+)\].*#[[:space:]]*cloudflare[[:space:]]*$ ]] && cf_nums+=("${BASH_REMATCH[1]}")
			done < <(ufw status numbered)
			for (( i=${#cf_nums[@]}-1; i>=0; i-- )); do ufw --force delete "${cf_nums[$i]}" >/dev/null; done
		fi
		echo "nginx updated ($total ranges; cloudflare-only snippet refreshed) and ufw 443 opened for Diana HTTPS title servers"
		return 0
	fi

	if command -v ufw >/dev/null 2>&1; then
		declare -A wanted=()
		for r in "${v4_ranges[@]}" "${v6_ranges[@]}"; do
			wanted["${r,,}"]=1
			ufw allow proto tcp from "$r" to any port 443 comment cloudflare >/dev/null
		done
		local stale_nums=() line num cidr i
		while IFS= read -r line; do
			if [[ $line =~ ^\[[[:space:]]*([0-9]+)\].*[[:space:]]([0-9a-fA-F.:]+/[0-9]+)[[:space:]]+#[[:space:]]*cloudflare[[:space:]]*$ ]]; then
				num=${BASH_REMATCH[1]}; cidr=${BASH_REMATCH[2],,}
				[[ -z ${wanted[$cidr]+x} ]] && stale_nums+=("$num")
			fi
		done < <(ufw status numbered)
		for (( i=${#stale_nums[@]}-1; i>=0; i-- )); do ufw --force delete "${stale_nums[$i]}" >/dev/null; done
		echo "nginx and ufw updated ($total ranges, removed ${#stale_nums[@]} stale rule(s))"
	else
		echo "nginx updated ($total ranges)"
	fi
}

# --- fresh install / in-place VPS bootstrap -------------------------------

cmd_install() {
	local offer_harden=1
	while [ $# -gt 0 ]; do
		case $1 in
		-y|--yes)    ASSUME_YES=1; shift ;;
		--no-harden) offer_harden=0; shift ;;
		*) die "$EX_USAGE" "unknown install option: $1" ;;
		esac
	done

	# Remote install when --host is set, or when run from a non-Debian/Ubuntu workstation.
	local is_deb=0
	if [ -f /etc/os-release ]; then
		local os_id os_like
		os_id=$(awk -F= '$1=="ID"{gsub(/"/,"",$2); print $2}' /etc/os-release)
		os_like=$(awk -F= '$1=="ID_LIKE"{gsub(/"/,"",$2); print $2}' /etc/os-release)
		case " ${os_id:-} ${os_like:-} " in *" debian "* | *" ubuntu "*) is_deb=1 ;; esac
	fi
	if [ "$FORCE_LOCAL" = 0 ] && { [ -n "$TARGET_HOST" ] || [ "$is_deb" = 0 ]; }; then
		local repo rtmp
		repo=$(repo_root)
		resolve_host
		step "Uploading repository snapshot to $TARGET_HOST for installation"
		rtmp=$(ssh_run "$TARGET_HOST" 'mktemp -d /tmp/diana-install.XXXXXX')
		[[ $rtmp =~ ^/tmp/diana-install\.[A-Za-z0-9]+$ ]] || die "$EX_ERR" "unexpected remote temp dir: $rtmp"
		register_cleanup "ssh_batch $(printf %q "$TARGET_HOST") \"rm -rf -- $(printf %q "$rtmp")\""
		tar -C "$repo" --exclude=.git --exclude=node_modules --exclude='.env*' \
			--exclude=./backend/bin --exclude=./backend/logs --exclude=./backend/cert \
			--exclude=./frontend/dist --exclude=./frontend/build -czf - . |
			ssh_run "$TARGET_HOST" "tar -xzf - -C $(printf %q "$rtmp")"
		local flag=""
		[ "$ASSUME_YES" = 1 ] && flag="--yes"
		[ "$offer_harden" = 0 ] && flag="${flag:+$flag }--no-harden"
		ssh_tty "$TARGET_HOST" "cd $(printf %q "$rtmp") && ./deploy.sh --local install $flag"
		return 0
	fi

	local repo
	repo=$(repo_root)
	need_terminal
	[ -f /etc/os-release ] && . /etc/os-release
	case " ${ID:-} ${ID_LIKE:-} " in *" debian "* | *" ubuntu "*) ;; *) die "$EX_ENV" "install requires Ubuntu or Debian" ;; esac
	[ -d /run/systemd/system ] || die "$EX_ENV" "install requires systemd (not a container)"
	local reexec_args=()
	[ "$ASSUME_YES" = 1 ] && reexec_args+=(--yes)
	[ "$offer_harden" = 0 ] && reexec_args+=(--no-harden)
	ensure_root_local install ${reexec_args[@]+"${reexec_args[@]}"}

	[ "${ID:-}-${VERSION_ID:-}" = ubuntu-26.04 ] || warn "tested on Ubuntu 26.04; detected ${PRETTY_NAME:-unknown}"
	local goarch
	case $(uname -m) in
	x86_64)  goarch=amd64 ;;
	aarch64) goarch=arm64 ;;
	*)       die "$EX_ENV" "unsupported architecture: $(uname -m)" ;;
	esac
	[ "$(df --output=avail -k /var | tail -n1)" -ge 4000000 ] || die "$EX_ENV" "at least 4 GB free required on /var"

	local holder
	holder=$(ss -Hltnp 'sport = :80' | grep -o 'users:(("[^"]*' | cut -d'"' -f2 | sort -u | tr '\n' ' ' || true)
	[[ -z $holder || $holder == "diana " ]] || die "$EX_ENV" "port 80 is used by ${holder}; stop/disable it first"

	local etc=/opt/diana/config certs=/opt/diana/cert webenv=/etc/cozynet/cozynet.env
	local site=/etc/nginx/sites-available/cozynet.conf cache=/var/cache/cozynet-setup
	local swap=$cache/swapfile tmp=""
	tmp=$(mktemp -d)
	register_cleanup "rm -rf -- $(printf %q "$tmp"); if [ -f $(printf %q "$swap") ]; then swapoff $(printf %q "$swap") 2>/dev/null || true; rm -f $(printf %q "$swap"); fi"

	is_aimedb_key() { [ -z "$1" ] || { [ "${#1}" = 16 ] && is_plain_or_empty "$1"; } || { echo "key must be 16 characters"; return 1; }; }
	is_cert_dir() {
		local f; [ -n "$1" ] || return 0
		for f in server.pem server.key billing.key; do [ -s "$1/$f" ] || { echo "missing $f in $1"; return 1; }; done
	}
	is_games() {
		local g; [ "$1" != all ] || return 0
		[ -n "$1" ] || { echo "specify at least one game"; return 1; }
		for g in $1; do [[ " $ALL_GAMES " == *" $g "* ]] || { echo "unknown game: $g"; return 1; }; done
	}
	has_game() { [[ " $GAMES " == *" $1 "* ]]; }

	local new_config=no new_install=no new_certs=no new_web=no self_signed=no
	[ -f "$etc/core.yaml" ] || new_config=yes
	[ -e /opt/diana/bin/diana ] || new_install=yes

	if [ "$new_config" = yes ]; then
		step "Game server"
		local guess
		guess=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n1)
		if [[ $guess =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]]; then
			note "$guess is a private address; use the public IP if cabinets connect over the internet."
		fi
		ask PUBLIC_IP "Address the games connect to" "$guess" is_server_ip
		ask SERVER_NAME "Network name" Diana is_label
		ask_secret DB_PASSWORD "Database password (Enter generates one)" "" is_password_or_empty
		ask_secret AIMEDB_KEY "Aime key, 16 chars (Enter leaves card service off)" "" is_aimedb_key
		ask GAMES "Games to enable ($ALL_GAMES)" all is_games
		[ "$GAMES" != all ] || GAMES=$ALL_GAMES
		ask_yes REGISTERED_ONLY "Allow only registered cabinets" yes
	else
		step "Keeping existing game server config in $etc"
		PUBLIC_IP=$(yaml_get "$etc/core.yaml" server hostname)
		REGISTERED_ONLY=no
		[ "$(yaml_get "$etc/core.yaml" server allow_unregistered_serials)" != False ] || REGISTERED_ONLY=yes
		GAMES=""
		local g
		for g in $ALL_GAMES; do
			if [ -f "$etc/$g.yaml" ] && [ "$(yaml_get "$etc/$g.yaml" server enable)" != False ]; then GAMES+="${GAMES:+ }$g"; fi
		done
	fi

	if [ ! -s "$certs/server.key" ] || [ ! -s "$certs/server.pem" ] || [ ! -s "$certs/billing.key" ]; then
		new_certs=yes
		ask CERT_DIR "Folder with server.pem, server.key, billing.key (Enter creates new set)" "" is_cert_dir
	fi
	if has_game idac && [ "$new_config" = yes ]; then
		ask IDAC_DATA "Initial D game folder or time release JSON (optional)" "" is_path_or_empty
	fi
	IDAC_DATA=${IDAC_DATA:-}
	[ -z "$IDAC_DATA" ] || IDAC_DATA=$(realpath "$IDAC_DATA")
	[ -z "${CERT_DIR:-}" ] || CERT_DIR=$(realpath "$CERT_DIR")

	if [ "$new_install" = yes ]; then
		step "First cabinet"
		ask_yes ADD_CABINET "Add a cabinet now" yes
		if [ "$ADD_CABINET" = yes ]; then
			ask ARCADE_NAME "Arcade name" "My Arcade" is_label
			ask KEYCHIP "Keychip ID (Enter generates one)" "" is_keychip_or_empty
			ask COUNTRY "Country (JPN/HKG/USA/...)" JPN is_country
		fi
	else
		ADD_CABINET=no
	fi

	if [ -f "$webenv" ]; then
		step "Keeping existing website config in $webenv"
		WEBSITE=yes
		env_get() { sed -n "s/^$1=//p" "$webenv" | tail -n1 | tr -d "\"'\r"; }
		DOMAIN=$(env_get DOMAIN)
		CDN_URL=$(env_get CDN_URL)
		TURNSTILE_SITE_KEY=$(env_get TURNSTILE_SITE_KEY)
		CLOUDFLARE=no
		[ ! -f /etc/nginx/conf.d/cloudflare-realip.conf ] || CLOUDFLARE=yes
		is_domain "$DOMAIN" >/dev/null || die "$EX_USAGE" "$webenv has no valid DOMAIN"
	else
		step "Website (Cozynet)"
		ask_yes WEBSITE "Install Cozynet web UI too (requires a domain)" no
	fi
	if [ "$WEBSITE" = yes ] && [ ! -f "$webenv" ]; then
		new_web=yes
		ask DOMAIN "Website domain" "" is_domain
		ask_yes CLOUDFLARE "Is the domain behind Cloudflare proxy" yes
		ask TLS_CERT "TLS certificate (.pem) for $DOMAIN (Enter: self-signed)" "" is_path_or_empty
		if [ -n "$TLS_CERT" ]; then
			is_key_file() { [ -s "$1" ] || { echo "no file at '$1'"; return 1; }; }
			ask TLS_KEY "Private key file" "" is_key_file
			openssl pkey -in "$TLS_KEY" -pubout -out /dev/null 2>/dev/null || die "$EX_USAGE" "cannot read key $TLS_KEY"
			[ "$(openssl x509 -in "$TLS_CERT" -noout -pubkey 2>/dev/null)" = "$(openssl pkey -in "$TLS_KEY" -pubout)" ] ||
				die "$EX_USAGE" "$TLS_CERT and $TLS_KEY do not match"
			TLS_CERT=$(realpath "$TLS_CERT")
			TLS_KEY=$(realpath "$TLS_KEY")
		fi
		ask TURNSTILE_SITE_KEY "Turnstile site key (optional)" "" is_plain_or_empty
		if [ -n "$TURNSTILE_SITE_KEY" ]; then
			is_secret() { [ -n "$1" ] && is_plain_or_empty "$1" || { echo "secret required with site key"; return 1; }; }
			ask_secret TURNSTILE_SECRET_KEY "Turnstile secret key" "" is_secret
		else
			TURNSTILE_SECRET_KEY=""
		fi
		ask CDN_URL "CDN base URL (optional)" "" is_plain_or_empty
	fi
	CDN_URL=${CDN_URL:-}
	TURNSTILE_SITE_KEY=${TURNSTILE_SITE_KEY:-}
	TURNSTILE_SECRET_KEY=${TURNSTILE_SECRET_KEY:-}

	step "Firewall"
	local ufw_on=no
	command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active' && ufw_on=yes
	if [ "$ufw_on" = yes ]; then
		note "ufw is active; required game ports will be opened."
		FIREWALL=yes
	else
		ask_yes FIREWALL "Enable ufw firewall (allows SSH, games, website)" "$new_install"
	fi

	step "Summary"
	note "Game server: $PUBLIC_IP (games: ${GAMES:-none})"
	note "Cabinets:    $([ "$REGISTERED_ONLY" = yes ] && echo "registered only" || echo "open")"
	[ "$new_certs" = yes ] && note "Certs:       ${CERT_DIR:-generate new set}"
	[ "$WEBSITE" = yes ] && note "Website:     https://$DOMAIN" || note "Website:     no"
	note "Firewall:    $FIREWALL"
	if [ "$ASSUME_YES" != 1 ]; then
		ask_yes GO "Proceed with installation" yes
		[ "$GO" = yes ] || die "$EX_OK" "aborted; nothing changed"
	fi

	cd "$repo"
	step "Installing system packages"
	export DEBIAN_FRONTEND=noninteractive
	local aptlog=/var/log/cozynet-setup-apt.log
	apt_get() {
		apt-get -q -o DPkg::Lock::Timeout=600 --no-install-recommends "$@" >"$aptlog" 2>&1 </dev/null || {
			tail -n 30 "$aptlog" >&2
			die "$EX_ERR" "apt-get $1 failed (full log: $aptlog)"
		}
	}
	apt_get update
	local pkgs=(postgresql openssl curl ca-certificates jq logrotate tar xz-utils git make)
	[ "$FIREWALL" = no ] || pkgs+=(ufw)
	if [ "$WEBSITE" = yes ]; then
		pkgs+=(cron)
		if ! command -v nginx >/dev/null 2>&1; then
			systemctl mask nginx.service >/dev/null 2>&1
			pkgs+=(nginx)
		fi
		if [ ! -x /usr/bin/node ]; then
			local nv_cand
			nv_cand=$(apt-cache policy nodejs | awk '/Candidate:/ { print $2 }')
			if ! dpkg --compare-versions "${nv_cand:-0}" ge 22; then
				install -d -m 755 /etc/apt/keyrings
				curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key -o /etc/apt/keyrings/nodesource.asc
				echo "deb [signed-by=/etc/apt/keyrings/nodesource.asc] https://deb.nodesource.com/node_24.x nodistro main" >/etc/apt/sources.list.d/nodesource.list
				apt_get update
				pkgs+=(nodejs)
			else
				pkgs+=(nodejs npm)
			fi
		fi
	fi
	apt_get install -y "${pkgs[@]}"
	if [ "$WEBSITE" = yes ]; then
		command -v npm >/dev/null 2>&1 || apt_get install -y npm
		[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || die "$EX_ENV" "Node.js 22+ required"
		[ "$(systemctl is-enabled nginx.service 2>/dev/null || true)" != masked ] || systemctl unmask nginx.service
		local nv
		nv=$(nginx -v 2>&1 | sed 's/.*nginx\/\([0-9.]*\).*/\1/')
		dpkg --compare-versions "$nv" ge 1.25.1 || die "$EX_ENV" "nginx 1.25.1+ required (found $nv)"
	fi

	step "Configuring Diana & certificates"
	id diana >/dev/null 2>&1 || useradd --system --home /opt/diana --shell /usr/sbin/nologin diana
	install -d -m 755 /opt/diana /opt/diana/releases
	install -d -o root -g diana -m 750 "$etc" "$certs"
	install -d -o diana -g diana /opt/diana/logs

	umask 077
	if [ "$new_config" = yes ]; then
		local c="$tmp/core.yaml" g
		cp backend/config/example/core.yaml "$c"
		[ -n "${DB_PASSWORD:-}" ] || DB_PASSWORD=$(openssl rand -hex 24)
		yaml_set "$c" server listen_address '"0.0.0.0"'
		yaml_set "$c" server hostname "\"$PUBLIC_IP\""
		yaml_set "$c" server name "\"$SERVER_NAME\""
		yaml_set "$c" server allow_unregistered_serials "$([ "$REGISTERED_ONLY" = yes ] && echo False || echo True)"
		yaml_set "$c" database password "\"$DB_PASSWORD\""
		[ -z "$CDN_URL" ] || yaml_set "$c" cdn public_url "\"$CDN_URL\""
		if [ -n "${AIMEDB_KEY:-}" ]; then yaml_set "$c" aimedb key "\"$AIMEDB_KEY\""; else yaml_set "$c" aimedb enable False; fi
		for g in $ALL_GAMES; do
			[ ! -f "$etc/$g.yaml" ] || continue
			cp "backend/config/example/$g.yaml" "$tmp/$g.yaml"
			has_game "$g" || yaml_set "$tmp/$g.yaml" server enable False
			[ "$g" != idac ] || yaml_set "$tmp/$g.yaml" server matching_host "\"$PUBLIC_IP\""
			install -o root -g diana -m 640 "$tmp/$g.yaml" "$etc/$g.yaml"
		done
		install -o root -g diana -m 640 "$c" "$etc/core.yaml"
	fi

	if [ "$new_certs" = yes ]; then
		local d=${CERT_DIR:-}
		if [ -z "$d" ]; then
			d="$tmp/cert"; mkdir "$d"
			openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 36500 -subj "/O=Diana/CN=Diana CA" \
				-addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" \
				-keyout "$d/ca.key" -out "$d/ca.crt" 2>/dev/null
			openssl req -newkey rsa:2048 -nodes -subj "/O=Diana/CN=ib.naominet.jp" -keyout "$d/server.key" -out "$d/server.csr" 2>/dev/null
			printf 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:ib.naominet.jp,DNS:*.naominet.jp,IP:%s\n' "$PUBLIC_IP" >"$d/ext"
			openssl x509 -req -in "$d/server.csr" -CA "$d/ca.crt" -CAkey "$d/ca.key" -set_serial "0x$(openssl rand -hex 15)" \
				-days 36500 -sha256 -extfile "$d/ext" -out "$d/server.pem" 2>/dev/null
			openssl genrsa -out "$d/billing.key" 1024 2>/dev/null
			openssl rsa -in "$d/billing.key" -pubout -outform DER -out "$d/billing.pub" 2>/dev/null
			install -d -m 755 /opt/diana/device
			install -m 644 "$d/ca.crt" "$d/billing.pub" /opt/diana/device/
		fi
		install -o root -g diana -m 640 "$d/server.pem" "$d/server.key" "$d/billing.key" "$certs/"
	fi
	umask 022

	step "Configuring PostgreSQL"
	systemctl enable --now postgresql >/dev/null 2>&1
	sql() { runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 "$@"; }
	cd /
	local i
	for i in $(seq 1 30); do sql -c 'SELECT 1' >/dev/null 2>&1 && break; [ "$i" -lt 30 ] || die "$EX_ERR" "PostgreSQL did not respond"; sleep 1; done
	local dbhost dbname dbuser
	dbhost=$(yaml_get "$etc/core.yaml" database host)
	dbname=$(yaml_get "$etc/core.yaml" database name)
	dbuser=$(yaml_get "$etc/core.yaml" database username)
	[[ $dbname =~ ^[a-z_][a-z0-9_]*$ && $dbuser =~ ^[a-z_][a-z0-9_]*$ ]] || die "$EX_USAGE" "invalid database name or user in $etc/core.yaml"
	case $dbhost in
	localhost|127.0.0.1)
		local others pgconf
		others=$(sql -Atc "SELECT count(*) FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres', '$dbname')")
		pgconf=$(dirname "$(sql -Atc 'SHOW config_file')")
		if [ "$others" = 0 ] && [ -d "$pgconf/conf.d" ] && [ ! -f "$pgconf/conf.d/diana.conf" ]; then
			sed 's/^synchronous_commit.*/synchronous_commit = on/' "$repo/backend/deploy/postgres/postgresql.conf" >"$pgconf/conf.d/diana.conf"
			chmod 644 "$pgconf/conf.d/diana.conf"
			systemctl restart postgresql
			for i in $(seq 1 30); do sql -c 'SELECT 1' >/dev/null 2>&1 && break; sleep 1; done
		fi
		sql -v u="$dbuser" <<-SQL
			\set pw '$(yaml_get "$etc/core.yaml" database password | sed "s/[\\\\']/\\\\&/g")'
			SELECT format('CREATE ROLE %I LOGIN', :'u') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'u') \gexec
			ALTER ROLE :"u" LOGIN PASSWORD :'pw';
		SQL
		[ "$(sql -Atc "SELECT count(*) FROM pg_database WHERE datname = '$dbname'")" = 1 ] ||
			runuser -u postgres -- createdb -O "$dbuser" "$dbname"
		;;
	*) note "core.yaml points at remote DB $dbhost; leaving it untouched." ;;
	esac
	cd "$repo"

	step "Installing services & master deploy binary"
	install -o root -g root -m 755 "$SCRIPT_PATH" "$INSTALLED_BIN"
	if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ] && [[ $SUDO_USER =~ ^[a-z_][a-z0-9_-]*$ ]]; then
		printf "%s ALL=(root) NOPASSWD: %s release backend *, %s release frontend *\n" "$SUDO_USER" "$INSTALLED_BIN" "$INSTALLED_BIN" \
			>/etc/sudoers.d/diana-deploy.new
		chmod 440 /etc/sudoers.d/diana-deploy.new
		visudo -cqf /etc/sudoers.d/diana-deploy.new && mv -f /etc/sudoers.d/diana-deploy.new /etc/sudoers.d/diana-deploy || rm -f /etc/sudoers.d/diana-deploy.new
	fi
	install -o root -g root -m 644 backend/deploy/systemd/diana.service \
		backend/deploy/backup/diana-backup.service \
		backend/deploy/backup/diana-backup.timer /etc/systemd/system/
	install -o root -g root -m 644 backend/deploy/logrotate/diana /etc/logrotate.d/diana
	install -d -o postgres -g postgres -m 700 /var/backups/diana
	if [ "$dbname" != aime ] && [ ! -f /etc/diana/backup.env ]; then
		install -d -m 700 /etc/diana
		(umask 077; echo "PGDATABASE=$dbname" >/etc/diana/backup.env)
	fi
	systemctl daemon-reload
	systemctl enable diana >/dev/null 2>&1
	systemctl enable --now diana-backup.timer >/dev/null 2>&1

	step "Building applications"
	local builder=cozynet-build
	id "$builder" >/dev/null 2>&1 || useradd --system --home "$cache/home" --shell /usr/sbin/nologin "$builder"
	install -d -o "$builder" -g "$builder" -m 755 "$cache" "$cache/home"
	rm -rf "$cache/src"
	install -d -o "$builder" -g "$builder" "$cache/src"
	tar -C "$repo" --exclude=node_modules --exclude='.env*' --exclude=./backend/bin --exclude=./backend/logs \
		--exclude=./backend/cert --exclude=./frontend/dist --exclude=./frontend/build -cf - ./backend ./frontend |
		runuser -u "$builder" -- tar -xf - --no-same-permissions -C "$cache/src"
	_build() {
		local d=$1; shift
		(cd "$d" && runuser -u "$builder" -- env -i HOME="$cache/home" CI=1 \
			PATH="$cache/go/bin:$cache/pnpm/node_modules/.bin:/usr/local/bin:/usr/bin:/bin" "$@")
	}

	local mem
	mem=$(awk '/^(MemTotal|SwapTotal):/ { n += $2 } END { print int(n / 1024) }' /proc/meminfo)
	if [ "$mem" -lt 3000 ]; then
		note "Low RAM (${mem} MB): creating temporary 2 GB build swap"
		rm -f "$swap"
		(umask 077; dd if=/dev/zero of="$swap" bs=1M count=2048 status=none)
		mkswap "$swap" >/dev/null
		swapon "$swap" || warn "swap activation failed; build may run out of memory"
	fi

	local gov want
	gov=go$(awk '$1 == "go" { print $2 }' backend/go.mod)
	if [ "$($cache/go/bin/go env GOVERSION 2>/dev/null || true)" != "$gov" ]; then
		note "Downloading $gov"
		want=$(curl -fsSL 'https://go.dev/dl/?mode=json&include=all' |
			jq -r --arg f "$gov.linux-$goarch.tar.gz" '[.[].files[] | select(.filename == $f)][0].sha256 // empty')
		[ -n "$want" ] || die "$EX_ERR" "go.dev has no $gov for $goarch"
		curl -fsSL "https://go.dev/dl/$gov.linux-$goarch.tar.gz" -o "$tmp/go.tgz"
		echo "$want  $tmp/go.tgz" | sha256sum -c --quiet || die "$EX_ERR" "SHA-256 mismatch on $gov download"
		rm -rf "$cache/go"
		tar -xzf "$tmp/go.tgz" --no-same-owner -C "$cache"
		rm -f "$tmp/go.tgz"
	fi
	_build "$cache/src/backend" env CGO_ENABLED=0 GOTOOLCHAIN=local make build >"$tmp/go.log" 2>&1 ||
		{ tail -n 40 "$tmp/go.log" >&2; die "$EX_ERR" "Diana build failed"; }
	ok "Built Diana"

	if [ "$WEBSITE" = yes ]; then
		local pnpm_spec web="$cache/src/frontend"
		pnpm_spec=$(jq -r '.packageManager' frontend/package.json)
		_build "$cache" npm install --silent --no-fund --no-audit --prefix "$cache/pnpm" "${pnpm_spec%%+*}"
		_build "$web" pnpm install --frozen-lockfile --reporter=silent
		_build "$web" env CDN_URL="$CDN_URL" TURNSTILE_SITE_KEY="$TURNSTILE_SITE_KEY" pnpm run build >"$tmp/web.log" 2>&1 ||
			{ tail -n 40 "$tmp/web.log" >&2; die "$EX_ERR" "Cozynet build failed"; }
		_build "$web" mkdir stage
		_build "$web" cp -r dist build package.json pnpm-lock.yaml stage/
		_build "$web/stage" pnpm install --prod --frozen-lockfile --config.node-linker=hoisted --reporter=silent
		_build "$web/stage" find node_modules -name .bin -type d -prune -exec rm -rf {} +
		ok "Built Cozynet"
	fi
	if [ -f "$swap" ]; then swapoff "$swap" 2>/dev/null || true; rm -f "$swap"; fi

	local sha rel tgz
	sha=$(git -c safe.directory='*' rev-parse HEAD 2>/dev/null || openssl rand -hex 20)
	rel=$(date -u +%Y%m%d-%H%M%S)-${sha::12}

	step "Starting Diana ($rel)"
	tgz=$(mktemp /tmp/diana-setup.XXXXXX)
	tar -czf "$tgz" --owner=0 --group=0 -C "$cache/src/backend" bin/diana bin/diana-db bin/diana-read data
	(cd / && env -u SUDO_USER "$INSTALLED_BIN" release backend install "$tgz" "$rel" 5) || {
		rm -f "$tgz"
		die "$EX_HEALTH" "Diana failed to start"
	}

	if [ "$FIREWALL" = yes ]; then
		step "Configuring ufw firewall"
		if [ "$ufw_on" = no ]; then
			ufw default deny incoming >/dev/null
			ufw default allow outgoing >/dev/null
			install -d -m 755 /run/sshd
			local ports p
			ports=$({ sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }'; ss -Hltnp | awk '/"sshd"/ { sub(/.*:/, "", $4); print $4 }'; } | sort -un)
			for p in ${ports:-22}; do ufw allow "$p/tcp" comment ssh >/dev/null; done
			[ ! -d /sys/class/net/tailscale0 ] || ufw allow in on tailscale0 >/dev/null
		fi
		ufw allow 80/tcp comment diana >/dev/null
		ufw allow 8443/tcp comment diana-billing >/dev/null
		ufw allow 22345/tcp comment diana-aimedb >/dev/null
		has_game idac && ufw allow 20001:20002/udp comment diana-idac-echo >/dev/null
		[ "$WEBSITE" = yes ] && [ "$CLOUDFLARE" = no ] && ufw allow 443/tcp comment cozynet >/dev/null
		[ "$ufw_on" = yes ] || ufw --force enable >/dev/null
	fi

	if [ "$ADD_CABINET" = yes ]; then
		step "Registering first cabinet"
		[ -n "${KEYCHIP:-}" ] || KEYCHIP=A69E-01A$(printf %08d "$(shuf -i 1-99999999 -n 1 --random-source=/dev/urandom)")
		local serial=${KEYCHIP//-/}
		(cd / && sql -d "$dbname" -v name="$ARCADE_NAME" -v serial="$serial" -v country="$COUNTRY") <<-'SQL'
			BEGIN;
			LOCK TABLE arcade, machine IN SHARE ROW EXCLUSIVE MODE;
			INSERT INTO arcade (name, nickname, country)
				SELECT :'name', :'name', :'country'
				WHERE NOT EXISTS (SELECT 1 FROM arcade WHERE name = :'name')
				  AND NOT EXISTS (SELECT 1 FROM machine WHERE serial = :'serial');
			UPDATE machine SET country = :'country' WHERE serial = :'serial';
			INSERT INTO machine (arcade, serial, country)
				SELECT (SELECT min(id) FROM arcade WHERE name = :'name'), :'serial', :'country'
				WHERE NOT EXISTS (SELECT 1 FROM machine WHERE serial = :'serial');
			COMMIT;
		SQL
		note "Keychip: ${serial:0:4}-${serial:4} ($ARCADE_NAME / $COUNTRY)"
	fi

	if [ -n "$IDAC_DATA" ]; then
		step "Importing Initial D time release data"
		(cd "$tmp" && CFG_core_server_log_dir="$tmp" /opt/diana/bin/diana-read --config "$etc" --workdir "$tmp" \
			--game SDGT --version 5 --binfolder "$IDAC_DATA") || warn "IDAC import skipped; check logs"
	fi

	if [ "$WEBSITE" = yes ]; then
		step "Starting Cozynet ($rel)"
		id cozynet >/dev/null 2>&1 || useradd --system --home /nonexistent --shell /usr/sbin/nologin cozynet
		install -d -o root -g cozynet -m 755 /opt/cozynet /opt/cozynet/releases
		install -d -o root -g root -m 700 /etc/cozynet
		install -o root -g root -m 644 frontend/deploy/systemd/cozynet.service /etc/systemd/system/
		(cd / && sql -d "$dbname" -v o="$dbuser" -v db="$dbname") <<-'SQL'
			SELECT 'CREATE ROLE cozynet LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'cozynet') \gexec
			GRANT CONNECT ON DATABASE :"db" TO cozynet;
			GRANT USAGE ON SCHEMA public TO cozynet;
			GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO cozynet;
			GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO cozynet;
			ALTER DEFAULT PRIVILEGES FOR ROLE :"o" IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO cozynet;
			ALTER DEFAULT PRIVILEGES FOR ROLE :"o" IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO cozynet;
		SQL
		if [ "$new_web" = yes ]; then
			local e="$tmp/cozynet.env"
			(umask 077; cp frontend/deploy/cozynet.env.example "$e")
			env_set() { ENV_VALUE=$2 awk -v k="$1" 'index($0, k "=") == 1 { print k "=" ENVIRON["ENV_VALUE"]; next } { print }' "$e" >"$e.new" && mv "$e.new" "$e"; }
			env_set DOMAIN "$DOMAIN"
			env_set JWT_SECRET "$(openssl rand -hex 32)"
			env_set RATELIMIT_KEY "$(openssl rand -hex 32)"
			env_set PGDATABASE "$dbname"
			env_set TURNSTILE_SITE_KEY "$TURNSTILE_SITE_KEY"
			env_set TURNSTILE_SECRET_KEY "$TURNSTILE_SECRET_KEY"
			env_set CDN_URL "$CDN_URL"
			install -o root -g root -m 600 "$e" "$webenv"
		fi
		systemctl daemon-reload
		systemctl enable cozynet >/dev/null 2>&1
		tgz=$(mktemp /tmp/cozynet-setup.XXXXXX)
		tar -czf "$tgz" --hard-dereference --owner=0 --group=0 -C "$cache/src/frontend/stage" dist build node_modules package.json pnpm-lock.yaml
		(cd / && env -u SUDO_USER "$INSTALLED_BIN" release frontend install "$tgz" "$rel" 5) || {
			rm -f "$tgz"
			die "$EX_HEALTH" "Cozynet failed to start"
		}

		local ssl="/etc/ssl/cloudflare/$DOMAIN"
		install -d -m 755 /etc/ssl/cloudflare
		if [ ! -s "$ssl.pem" ]; then
			if [ -n "${TLS_CERT:-}" ]; then
				install -m 644 "$TLS_CERT" "$ssl.pem"
				install -m 600 "$TLS_KEY" "$ssl.key"
			else
				(umask 077; openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 3650 -subj "/CN=$DOMAIN" \
					-addext "subjectAltName=DNS:$DOMAIN,DNS:www.$DOMAIN" -keyout "$ssl.key" -out "$ssl.pem" 2>/dev/null)
				chmod 644 "$ssl.pem"
				self_signed=yes
			fi
		fi
		install -d -m 755 /etc/nginx/snippets
		install -m 644 frontend/deploy/nginx/cozynet-security-headers.conf /etc/nginx/snippets/
		[ -f "$site" ] || sed "s/example\.com/$DOMAIN/g" frontend/deploy/nginx/cozynet.conf >"$site"
		ln -sf "$site" /etc/nginx/sites-enabled/cozynet.conf
		rm -f /etc/nginx/sites-enabled/default
		nginx -t 2>"$tmp/nginx.log" || { cat "$tmp/nginx.log" >&2; die "$EX_USAGE" "nginx config test failed"; }
		systemctl enable nginx >/dev/null 2>&1
		systemctl restart nginx
		if [ "$CLOUDFLARE" = yes ]; then
			if [ "$FIREWALL" = yes ]; then
				echo "0 4 1 * * root $INSTALLED_BIN --local config cloudflare-ips" >/etc/cron.d/cloudflare-ips
				"$INSTALLED_BIN" --local config cloudflare-ips
			else
				install -m 644 frontend/deploy/nginx/cloudflare-realip.conf /etc/nginx/conf.d/
				systemctl reload nginx
			fi
		fi
	fi

	step "Installation complete"
	ok "Diana listening on $PUBLIC_IP"
	[ "$WEBSITE" = yes ] && ok "Website: https://$DOMAIN"
	[ "$self_signed" = yes ] && warn "Self-signed TLS certificate installed at $ssl.pem"
	if [ "$offer_harden" = 1 ] && [ ! -f /etc/ssh/sshd_config.d/00-hardening.conf ]; then
		if [ "$ASSUME_YES" != 1 ] && [ -t 0 ] && [ -t 1 ]; then
			local run_harden
			ask_yes run_harden "Run OS & SSH hardening now (recommended on fresh VPS)" "$new_install"
			[ "$run_harden" = yes ] && cmd_harden
		else
			note "Next: run './deploy.sh harden' to harden SSH, unattended-upgrades, and Tailscale."
		fi
	fi
}

# --- OS, SSH, firewall & Tailscale hardening ------------------------------

cmd_harden() {
	while [ $# -gt 0 ]; do
		case $1 in
		-y|--yes) ASSUME_YES=1; shift ;;
		*) die "$EX_USAGE" "unknown harden option: $1" ;;
		esac
	done

	local is_deb=0
	if [ -f /etc/os-release ]; then
		local os_id os_like
		os_id=$(awk -F= '$1=="ID"{gsub(/"/,"",$2); print $2}' /etc/os-release)
		os_like=$(awk -F= '$1=="ID_LIKE"{gsub(/"/,"",$2); print $2}' /etc/os-release)
		case " ${os_id:-} ${os_like:-} " in *" debian "* | *" ubuntu "*) is_deb=1 ;; esac
	fi
	if [ "$FORCE_LOCAL" = 0 ] && { [ -n "$TARGET_HOST" ] || [ "$is_deb" = 0 ]; }; then
		resolve_host
		local rtmp flag=""
		rtmp=$(ssh_run "$TARGET_HOST" 'mktemp /tmp/diana-harden.XXXXXX')
		[[ $rtmp =~ ^/tmp/diana-harden\.[A-Za-z0-9]+$ ]] || die "$EX_ERR" "unexpected remote temp file: $rtmp"
		register_cleanup "ssh_batch $(printf %q "$TARGET_HOST") \"rm -f -- $(printf %q "$rtmp")\""
		scp_run "$SCRIPT_PATH" "$TARGET_HOST:$rtmp"
		[ "$ASSUME_YES" = 1 ] && flag="--yes"
		step "Running VPS hardening on $TARGET_HOST"
		ssh_tty "$TARGET_HOST" "chmod 700 $(printf %q "$rtmp") && bash $(printf %q "$rtmp") --local harden $flag"
		return 0
	fi

	need_terminal
	[ "$is_deb" = 1 ] || die "$EX_ENV" "harden requires Ubuntu or Debian"
	[ -d /run/systemd/system ] || die "$EX_ENV" "harden requires systemd (not a container)"
	ensure_root_local harden $([ "$ASSUME_YES" = 1 ] && echo --yes || true)

	is_unix_user() {
		[[ $1 =~ ^[a-z_][a-z0-9_-]{0,31}$ && $1 != root ]] || { echo "give a non-root Linux username"; return 1; }
	}
	is_ssh_port() {
		[[ $1 =~ ^[0-9]+$ ]] && (( 10#$1 >= 22 && 10#$1 <= 65535 )) || { echo "port must be 22-65535"; return 1; }
	}
	is_ssh_pubkey() {
		[[ $1 =~ ^(from=[^[:space:]]+[[:space:]]+)?(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)[[:space:]]+[A-Za-z0-9+/=]+ ]] ||
			{ echo "paste a valid SSH public key (e.g. ssh-ed25519 AAAA...)"; return 1; }
	}
	has_valid_keys() {
		local f=$1
		[ -s "$f" ] && grep -Eq '(^|[[:space:]])(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com)[[:space:]]+[A-Za-z0-9+/=]+' "$f"
	}

	local harden_conf=/etc/ssh/sshd_config.d/00-hardening.conf
	local def_user=${SUDO_USER:-}
	[ "$def_user" != root ] || def_user=""
	if [ -z "$def_user" ] && [ -f "$harden_conf" ]; then
		def_user=$(awk '$1 == "AllowUsers" { print $2; exit }' "$harden_conf" || true)
	fi
	local def_port=2222
	if [ -f "$harden_conf" ]; then
		def_port=$(awk '$1 == "Port" && $2 != 22 { print $2; exit }' "$harden_conf" || true)
		def_port=${def_port:-2222}
	fi

	step "VPS OS & SSH Hardening"
	note "Keep this SSH session open and verify new connections in a second terminal."
	ask ADMIN_USER "Admin sudo username (non-root)" "$def_user" is_unix_user
	ask SSH_PORT "SSH port (2222 recommended)" "$def_port" is_ssh_port
	ask_yes ENABLE_UPGRADES "Enable automatic security updates (unattended-upgrades)" yes
	local ts_installed=no
	command -v tailscale >/dev/null 2>&1 && ts_installed=yes
	ask_yes ENABLE_TAILSCALE "Install / ensure Tailscale is active for private SSH" yes
	ask_yes LOCK_ROOT "Lock root password (passwd -l root)" yes

	# Ensure admin user exists, is in sudo group, and has authorized_keys BEFORE touching sshd.
	local user_home auth_keys
	if ! id "$ADMIN_USER" >/dev/null 2>&1; then
		step "Creating admin user $ADMIN_USER"
		adduser --disabled-password --gecos "" "$ADMIN_USER"
		usermod -aG sudo "$ADMIN_USER"
	elif ! id -nG "$ADMIN_USER" | grep -qw sudo; then
		usermod -aG sudo "$ADMIN_USER"
	fi
	user_home=$(getent passwd "$ADMIN_USER" | cut -d: -f6)
	[ -n "$user_home" ] && [ -d "$user_home" ] || die "$EX_ENV" "home directory missing for $ADMIN_USER"
	auth_keys="$user_home/.ssh/authorized_keys"

	if ! has_valid_keys "$auth_keys"; then
		if has_valid_keys /root/.ssh/authorized_keys; then
			step "Copying /root/.ssh/authorized_keys to $ADMIN_USER"
			install -d -o "$ADMIN_USER" -g "$ADMIN_USER" -m 700 "$user_home/.ssh"
			install -o "$ADMIN_USER" -g "$ADMIN_USER" -m 600 /root/.ssh/authorized_keys "$auth_keys"
		elif [ -n "${SSH_PUBKEY:-}" ] || [ "$ASSUME_YES" != 1 ]; then
			ask SSH_PUBKEY "SSH public key for $ADMIN_USER (required before disabling passwords)" "" is_ssh_pubkey
			install -d -o "$ADMIN_USER" -g "$ADMIN_USER" -m 700 "$user_home/.ssh"
			(umask 077; printf '%s\n' "$SSH_PUBKEY" >>"$auth_keys")
			chown "$ADMIN_USER:$ADMIN_USER" "$auth_keys"
			chmod 600 "$auth_keys"
		fi
	fi
	has_valid_keys "$auth_keys" ||
		die "$EX_ENV" "refusing to harden SSH: no valid SSH public key in $auth_keys"
	ok "Verified SSH authorized_keys and sudo membership for $ADMIN_USER"

	step "Hardening summary"
	note "Admin user:          $ADMIN_USER (sudo + key verified)"
	note "SSH hardening:       $harden_conf (port $SSH_PORT, key-only, no root login)"
	note "Security updates:    $ENABLE_UPGRADES"
	note "Tailscale:           $ENABLE_TAILSCALE (installed: $ts_installed)"
	note "Lock root password:  $LOCK_ROOT"
	if [ "$ASSUME_YES" != 1 ]; then
		local go
		ask_yes go "Apply hardening changes" yes
		[ "$go" = yes ] || { echo "Aborted."; return 0; }
	fi

	export DEBIAN_FRONTEND=noninteractive
	local pkgs=(ufw)
	[ "$ENABLE_UPGRADES" = yes ] && pkgs+=(unattended-upgrades)
	step "Installing packages (${pkgs[*]})"
	apt-get -q -o DPkg::Lock::Timeout=600 update >/dev/null
	apt-get -q -o DPkg::Lock::Timeout=600 install -y --no-install-recommends "${pkgs[@]}" >/dev/null

	if [ "$ENABLE_UPGRADES" = yes ]; then
		step "Configuring unattended-upgrades"
		cat >/etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
EOF
		chmod 644 /etc/apt/apt.conf.d/20auto-upgrades
		systemctl enable --now unattended-upgrades >/dev/null 2>&1 || true
		ok "Automatic security updates enabled"
	fi

	step "Setting ufw firewall defaults"
	local ufw_active=0
	ufw status | grep -q '^Status: active' && ufw_active=1
	ufw default deny incoming >/dev/null
	ufw default allow outgoing >/dev/null
	local cur_ports p
	cur_ports=$({ sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }'; ss -Hltnp | awk '/"sshd"/ { sub(/.*:/, "", $4); print $4 }'; } | sort -un)
	for p in ${cur_ports:-22}; do ufw allow "$p/tcp" comment ssh >/dev/null; done
	ufw allow "$SSH_PORT/tcp" comment ssh-hardened >/dev/null
	[ ! -d /sys/class/net/tailscale0 ] || ufw allow in on tailscale0 >/dev/null
	[ "$ufw_active" = 1 ] || ufw --force enable >/dev/null
	ok "ufw active (default deny incoming, SSH port $SSH_PORT allowed)"

	step "Hardening sshd ($harden_conf)"
	local keep_22_temp=0
	if [ "$SSH_PORT" != 22 ] && [ ! -f "$harden_conf" ]; then
		keep_22_temp=1
	fi
	local ssh_bak=""
	[ -f "$harden_conf" ] && { ssh_bak=$(mktemp /tmp/sshd-harden.bak.XXXXXX); cp -p "$harden_conf" "$ssh_bak"; }
	register_cleanup "rm -f -- ${ssh_bak:+$(printf %q "$ssh_bak")}"

	_write_sshd_harden() {
		local include_22=$1
		install -d -m 755 /etc/ssh/sshd_config.d
		{
			echo "# Managed by diana-deploy harden"
			[ "$include_22" = 1 ] && echo "Port 22"
			echo "Port $SSH_PORT"
			echo "AllowUsers $ADMIN_USER"
			cat <<'SSHCONF'
PermitRootLogin no
AuthenticationMethods publickey
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitEmptyPasswords no
MaxAuthTries 3
LoginGraceTime 20
MaxSessions 4
ClientAliveInterval 300
ClientAliveCountMax 2
X11Forwarding no
AllowAgentForwarding no
AllowTcpForwarding no
PermitTunnel no
PermitUserEnvironment no
LogLevel VERBOSE

# diana-read imports static data through a local tunnel to PostgreSQL
SSHCONF
			printf 'Match User %s\n    AllowTcpForwarding local\n    PermitOpen 127.0.0.1:5432\n' "$ADMIN_USER"
		} >"${harden_conf}.new"
		chown root:root "${harden_conf}.new"
		chmod 644 "${harden_conf}.new"
		mv -f "${harden_conf}.new" "$harden_conf"
	}

	_reload_sshd() {
		if systemctl is-active --quiet ssh.socket 2>/dev/null; then
			systemctl daemon-reload
			systemctl restart ssh.socket
		fi
		systemctl restart ssh 2>/dev/null || systemctl restart sshd
	}

	_write_sshd_harden "$keep_22_temp"
	if ! sshd -t; then
		[ -n "$ssh_bak" ] && [ -f "$ssh_bak" ] && mv -f "$ssh_bak" "$harden_conf" || rm -f "$harden_conf"
		die "$EX_ERR" "sshd -t failed; restored previous SSH config"
	fi
	_reload_sshd
	rm -f -- "${ssh_bak:-}"
	ok "sshd hardened and restarted (listening on port $SSH_PORT)"

	if [ "$keep_22_temp" = 1 ] && [ "$ASSUME_YES" != 1 ]; then
		note "Port 22 is still temporarily open alongside port $SSH_PORT."
		note "In a SECOND terminal, verify: ssh -p $SSH_PORT $ADMIN_USER@<server-ip>"
		local drop_22
		ask_yes drop_22 "Confirmed port $SSH_PORT works; remove port 22 now" no
		if [ "$drop_22" = yes ]; then
			_write_sshd_harden 0
			sshd -t && _reload_sshd
			ufw delete allow 22/tcp >/dev/null 2>&1 || true
			ufw delete allow OpenSSH >/dev/null 2>&1 || true
			ok "Removed port 22 from sshd and ufw"
		else
			note "Keeping port 22 open for now. Re-run 'harden' once you verify port $SSH_PORT."
		fi
	fi

	if [ "$ENABLE_TAILSCALE" = yes ]; then
		step "Tailscale"
		if ! command -v tailscale >/dev/null 2>&1; then
			curl -fsSL https://tailscale.com/install.sh | sh
		fi
		systemctl enable --now tailscaled >/dev/null 2>&1 || true
		local ts_ip
		ts_ip=$(tailscale ip -4 2>/dev/null | head -n1 || true)
		if [ -z "$ts_ip" ]; then
			note "Bringing up Tailscale (approve this node in the printed URL)..."
			tailscale up
			ts_ip=$(tailscale ip -4 2>/dev/null | head -n1 || true)
		fi
		if [ -n "$ts_ip" ]; then
			ufw allow in on tailscale0 >/dev/null
			ok "Tailscale active ($ts_ip) and allowed on tailscale0"
			note "Remember to disable key expiry for this node in the Tailscale admin console."
			local close_pub=${CLOSE_PUBLIC_SSH:-}
			if [ -z "$close_pub" ] && [ "$ASSUME_YES" != 1 ]; then
				note "In a SECOND terminal, verify: ssh -p $SSH_PORT $ADMIN_USER@$ts_ip"
				ask_yes close_pub "Confirmed Tailscale SSH works; close public SSH port $SSH_PORT in ufw" no
			fi
			if [ "${close_pub:-no}" = yes ]; then
				ufw delete allow "$SSH_PORT/tcp" >/dev/null 2>&1 || true
				ufw delete allow 22/tcp >/dev/null 2>&1 || true
				ufw delete allow OpenSSH >/dev/null 2>&1 || true
				ok "Closed public SSH in ufw (SSH reachable over tailscale0 only)"
			fi
		else
			warn "Tailscale has no IPv4 address yet; leaving public SSH port $SSH_PORT open"
		fi
	fi

	if [ "$LOCK_ROOT" = yes ]; then
		passwd -l root >/dev/null 2>&1 && ok "Locked root password" || warn "Could not lock root password"
	fi
	if [ -f /etc/motd ] && grep -qi 'cloud-init' /etc/motd 2>/dev/null; then
		: >/etc/motd
	fi

	step "Hardening complete"
	ufw status numbered | sed 's/^/  /'
}

# --- sync server helpers, units, sudoers & nginx --------------------------

cmd_sync() {
	local repo
	repo=$(repo_root)
	cd "$repo"
	local domain=${DOMAIN:-}
	local files=(
		deploy.sh
		backend/deploy/backup/diana-backup.service
		backend/deploy/backup/diana-backup.timer
		backend/deploy/systemd/diana.service
		backend/deploy/logrotate/diana
		backend/deploy/nginx/diana-title.conf
		frontend/deploy/systemd/cozynet.service
		frontend/deploy/nginx/cozynet-security-headers.conf
		frontend/deploy/nginx/cozynet.conf
	)

	local sync_script
	read -r -d '' sync_script <<'REMOTE' || true
set -euo pipefail
tmp=$1
user=$2
domain=$3

# 1. Install single authoritative master binary and clean up legacy helpers
install -o root -g root -m 755 "$tmp/deploy.sh" /usr/local/sbin/diana-deploy
rm -f /usr/local/sbin/diana-release /usr/local/sbin/cozynet-release \
      /usr/local/sbin/diana-backup /usr/local/sbin/update-cloudflare-ips.sh

# 2. Least-privilege sudoers rule (release subcommands only)
printf "%s ALL=(root) NOPASSWD: /usr/local/sbin/diana-deploy release backend *, /usr/local/sbin/diana-deploy release frontend *\n" "$user" \
	> /etc/sudoers.d/diana-deploy.new
chmod 440 /etc/sudoers.d/diana-deploy.new
visudo -cqf /etc/sudoers.d/diana-deploy.new
mv -f /etc/sudoers.d/diana-deploy.new /etc/sudoers.d/diana-deploy
rm -f /etc/sudoers.d/release-helpers /etc/sudoers.d/diana-release

# 3. Systemd units, logrotate, and Cloudflare cron
install -o root -g root -m 644 "$tmp/diana-backup.service" /etc/systemd/system/diana-backup.service
install -o root -g root -m 644 "$tmp/diana-backup.timer" /etc/systemd/system/diana-backup.timer
install -o root -g root -m 644 "$tmp/diana.service" /etc/systemd/system/diana.service
install -o root -g root -m 644 "$tmp/cozynet.service" /etc/systemd/system/cozynet.service
install -o root -g root -m 644 "$tmp/diana" /etc/logrotate.d/diana
if [ -f /etc/cron.d/cloudflare-ips ]; then
	echo '0 4 1 * * root /usr/local/sbin/diana-deploy --local config cloudflare-ips' > /etc/cron.d/cloudflare-ips
	chmod 644 /etc/cron.d/cloudflare-ips
fi
systemctl daemon-reload

# 4. Nginx security headers + site configs (preserve domains, rollback on nginx -t failure)
if [ -d /etc/nginx ]; then
	install -d -o root -g root -m 755 /etc/nginx/snippets
	install -o root -g root -m 644 "$tmp/cozynet-security-headers.conf" /etc/nginx/snippets/cozynet-security-headers.conf

	if [ -f /etc/nginx/sites-available/cozynet.conf ]; then
		if [ -z "$domain" ]; then
			domain=$(awk '/^[[:space:]]*server_name[[:space:]]+/ { gsub(/;/, "", $2); if ($2 !~ /^www\./) { print $2; exit } }' /etc/nginx/sites-available/cozynet.conf || true)
		fi
		[ -n "$domain" ] || { echo "No server_name in cozynet.conf; re-run with DOMAIN=your.domain" >&2; exit 2; }
		[[ $domain =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Unexpected nginx domain: $domain" >&2; exit 2; }

		bak=$(mktemp /tmp/cozynet.conf.bak.XXXXXX)
		cp -p /etc/nginx/sites-available/cozynet.conf "$bak"
		sed "s/example\.com/${domain}/g" "$tmp/cozynet.conf" > /etc/nginx/sites-available/cozynet.conf.new
		if [ -e /etc/nginx/sites-enabled/diana-title.conf ] && [ -f /etc/nginx/snippets/cloudflare-only.conf ]; then
			sed -i 's|^[[:space:]]*#[[:space:]]*include /etc/nginx/snippets/cloudflare-only\.conf;|    include /etc/nginx/snippets/cloudflare-only.conf;|' /etc/nginx/sites-available/cozynet.conf.new
		fi
		chown root:root /etc/nginx/sites-available/cozynet.conf.new
		chmod 644 /etc/nginx/sites-available/cozynet.conf.new
		mv -f /etc/nginx/sites-available/cozynet.conf.new /etc/nginx/sites-available/cozynet.conf

		if nginx -t; then
			rm -f "$bak"
			systemctl is-active --quiet nginx && systemctl reload nginx
		else
			mv -f "$bak" /etc/nginx/sites-available/cozynet.conf
			echo "nginx -t failed; restored previous cozynet.conf" >&2
			exit 4
		fi
	fi

	if [ -f /etc/nginx/sites-available/diana-title.conf ]; then
		title_names=$(awk '/^[[:space:]]*server_name[[:space:]]+/ { sub(/^[[:space:]]*server_name[[:space:]]+/, ""); sub(/;[[:space:]]*$/, ""); print; exit }' /etc/nginx/sites-available/diana-title.conf || true)
		cert_domain=$(awk '/^[[:space:]]*ssl_certificate[[:space:]]+\/etc\/letsencrypt\/live\// { sub(/^.*\/etc\/letsencrypt\/live\//, ""); sub(/\/.*$/, ""); print; exit }' /etc/nginx/sites-available/diana-title.conf || true)
		if [ -n "$title_names" ] && [ -n "$cert_domain" ]; then
			tbak=$(mktemp /tmp/diana-title.conf.bak.XXXXXX)
			cp -p /etc/nginx/sites-available/diana-title.conf "$tbak"
			sed \
				-e "s|server_name title\.example\.com;|server_name ${title_names};|" \
				-e "s|title\.example\.com|${cert_domain}|g" \
				"$tmp/diana-title.conf" > /etc/nginx/sites-available/diana-title.conf.new
			chown root:root /etc/nginx/sites-available/diana-title.conf.new
			chmod 644 /etc/nginx/sites-available/diana-title.conf.new
			mv -f /etc/nginx/sites-available/diana-title.conf.new /etc/nginx/sites-available/diana-title.conf

			if nginx -t; then
				rm -f "$tbak"
				systemctl is-active --quiet nginx && systemctl reload nginx
			else
				mv -f "$tbak" /etc/nginx/sites-available/diana-title.conf
				echo "nginx -t failed; restored previous diana-title.conf" >&2
				exit 4
			fi
		fi
	fi
fi

# 5. Cozynet permissions hardening
if [ -d /opt/cozynet ]; then
	chmod 755 /opt/cozynet
	[ -d /opt/cozynet/releases ] && chmod 755 /opt/cozynet/releases
	if [ -L /opt/cozynet/current ]; then
		cur=$(readlink -f /opt/cozynet/current || true)
		[ -n "$cur" ] && [ -d "$cur" ] && chmod 755 "$cur" && { [ -d "$cur/dist" ] && chmod -R a+rX "$cur/dist" || true; }
	fi
fi
if id -nG www-data 2>/dev/null | grep -qw cozynet; then
	gpasswd -d www-data cozynet >/dev/null
	systemctl is-active --quiet nginx && systemctl reload nginx
fi

# 6. Validate /etc/cozynet/cozynet.env permissions & required keys (no secret values printed)
if [ -f /etc/cozynet/cozynet.env ]; then
	chown root:root /etc/cozynet/cozynet.env
	chmod 600 /etc/cozynet/cozynet.env
	jwt_len=$({ grep -E '^[[:space:]]*JWT_SECRET=' /etc/cozynet/cozynet.env || true; } | head -n1 | cut -d= -f2- | tr -d "\"'\r\n " | wc -c)
	[ "${jwt_len:-0}" -ge 32 ] || echo "WARNING: JWT_SECRET in /etc/cozynet/cozynet.env is missing or <32 chars" >&2
	ts_site=$(grep -Ec '^[[:space:]]*TURNSTILE_SITE_KEY=.+' /etc/cozynet/cozynet.env || true)
	ts_sec=$(grep -Ec '^[[:space:]]*TURNSTILE_SECRET_KEY=.+' /etc/cozynet/cozynet.env || true)
	[ "$ts_site" -eq "$ts_sec" ] || echo "WARNING: TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY mismatch" >&2
fi

rm -rf -- "$tmp"
REMOTE

	if is_vps_local; then
		ensure_root_local sync
		local ltmp user
		ltmp=$(mktemp -d /tmp/diana-sync.XXXXXX)
		register_cleanup "rm -rf -- $(printf %q "$ltmp")"
		cp -f "${files[@]}" "$ltmp/"
		user=${SUDO_USER:-root}
		step "Syncing local host configs and $INSTALLED_BIN"
		bash -c "$sync_script" _ "$ltmp" "$user" "$domain"
		ok "$INSTALLED_BIN synced"
		return 0
	fi

	need_terminal
	resolve_host
	local user tmp
	user=$(ssh_run "$TARGET_HOST" id -un)
	[[ $user =~ ^[a-z_][a-z0-9_-]*$ ]] || die "$EX_ERR" "unexpected remote username: $user"
	tmp=$(ssh_run "$TARGET_HOST" 'mktemp -d /tmp/diana-sync.XXXXXX')
	[[ $tmp =~ ^/tmp/diana-sync\.[A-Za-z0-9]+$ ]] || die "$EX_ERR" "unexpected remote temp dir: $tmp"
	register_cleanup "ssh_batch $(printf %q "$TARGET_HOST") \"rm -rf -- $(printf %q "$tmp")\""

	scp_run "${files[@]}" "$TARGET_HOST:$tmp/"
	step "Syncing $INSTALLED_BIN, systemd units, sudoers, and nginx configs to $TARGET_HOST"
	note "Sudo on $TARGET_HOST will prompt for your password once."
	ssh_tty "$TARGET_HOST" "sudo bash -c $(printf %q "$sync_script") _ $(printf %q "$tmp") $(printf %q "$user") $(printf %q "$domain")"

	local want have
	want=$(sha256sum deploy.sh | cut -d' ' -f1)
	have=$(ssh_batch "$TARGET_HOST" "sha256sum $INSTALLED_BIN" | cut -d' ' -f1)
	[ "$want" = "$have" ] || die "$EX_HEALTH" "$INSTALLED_BIN on $TARGET_HOST does not match deploy.sh"
	ok "$INSTALLED_BIN matches repo ($want)"
	ssh_batch "$TARGET_HOST" "sudo -n $INSTALLED_BIN release backend status | head -n1" | sed 's/^/  backend:  /'
	ssh_batch "$TARGET_HOST" "sudo -n $INSTALLED_BIN release frontend status | head -n1" | sed 's/^/  frontend: /'
}

# --- build & deploy / update ----------------------------------------------

_ensure_remote_synced() {
	local repo want have
	repo=$(repo_root)
	want=$(sha256sum "$repo/deploy.sh" | cut -d' ' -f1)
	have=$(ssh_batch "$TARGET_HOST" "sha256sum $INSTALLED_BIN 2>/dev/null | cut -d' ' -f1" || true)
	if [ "$want" = "$have" ] && ssh_batch "$TARGET_HOST" "sudo -n $INSTALLED_BIN release backend status >/dev/null 2>&1"; then
		return 0
	fi
	if [ "$ASSUME_YES" != 1 ] && [ -t 0 ] && [ -t 1 ]; then
		warn "$INSTALLED_BIN (or sudoers) on $TARGET_HOST is missing or outdated."
		local do_sync
		ask_yes do_sync "Run sync now before continuing" yes
		[ "$do_sync" = yes ] || die "$EX_ENV" "aborted; run: ./deploy.sh sync"
		cmd_sync
	else
		die "$EX_ENV" "$INSTALLED_BIN (or /etc/sudoers.d/diana-deploy) on $TARGET_HOST is missing or outdated; run: ./deploy.sh sync"
	fi
}

cmd_deploy() {
	local target="" announce=1
	while [ $# -gt 0 ]; do
		case $1 in
		backend|frontend|both)
			[ -z "$target" ] || die "$EX_USAGE" "usage: deploy.sh deploy [backend|frontend|both] [--no-announce]"
			target=$1; shift ;;
		--no-announce) announce=0; shift ;;
		*) die "$EX_USAGE" "usage: deploy.sh deploy [backend|frontend|both] [--no-announce]" ;;
		esac
	done
	target=${target:-both}

	local repo sha rel stage
	repo=$(repo_root)
	cd "$repo"

	if ! is_vps_local; then
		resolve_host
		_ensure_remote_synced
	fi

	sha=$(git rev-parse --short=12 HEAD 2>/dev/null || openssl rand -hex 6)
	rel=$(date -u +%Y%m%d-%H%M%S)-$sha
	stage=$(mktemp -d /tmp/diana-build.XXXXXX)
	register_cleanup "rm -rf -- $(printf %q "$stage")"

	local backend_tgz="" frontend_tgz=""
	if [[ $target == both || $target == backend ]]; then
		step "Building backend ($rel)"
		command -v go >/dev/null 2>&1 || die "$EX_ENV" "go is required to build backend"
		(cd backend && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 make build)
		backend_tgz="$stage/backend.tgz"
		tar -czf "$backend_tgz" -C backend bin/diana bin/diana-db bin/diana-read data
		ok "Packaged backend release"
	fi
	if [[ $target == both || $target == frontend ]]; then
		step "Building frontend ($rel)"
		command -v pnpm >/dev/null 2>&1 || die "$EX_ENV" "pnpm is required to build frontend"
		(
			cd frontend
			if [ -f .env.production.local ]; then
				set -a; . ./.env.production.local; set +a
			fi
			pnpm install --frozen-lockfile --reporter=silent
			pnpm run typecheck
			pnpm run build
		)
		local fstage="$stage/frontend"
		mkdir -p "$fstage"
		cp -r frontend/dist frontend/build frontend/package.json frontend/pnpm-lock.yaml "$fstage/"
		(cd "$fstage" && pnpm install --prod --frozen-lockfile --config.node-linker=hoisted --reporter=silent &&
			find node_modules -name .bin -type d -prune -exec rm -rf {} +)
		frontend_tgz="$stage/frontend.tgz"
		tar -czf "$frontend_tgz" --hard-dereference -C "$fstage" dist build node_modules package.json pnpm-lock.yaml
		ok "Packaged frontend release"
	fi

	if is_vps_local; then
		local run_rel=("$INSTALLED_BIN")
		[ "$(id -u)" = 0 ] || run_rel=(sudo "$INSTALLED_BIN")
		[ -n "$backend_tgz" ] && "${run_rel[@]}" release backend install "$backend_tgz" "$rel" 5
		[ -n "$frontend_tgz" ] && "${run_rel[@]}" release frontend install "$frontend_tgz" "$rel" 5
		ok "Deployment complete ($rel)"
		return 0
	fi

	if [ -n "$backend_tgz" ]; then
		step "Deploying backend $rel to $TARGET_HOST"
		local rtmp
		rtmp=$(ssh_batch "$TARGET_HOST" 'mktemp /tmp/backend-release.XXXXXX')
		[[ $rtmp =~ ^/tmp/backend-release\.[A-Za-z0-9]+$ ]] || die "$EX_ERR" "unexpected remote temp path: $rtmp"
		register_cleanup "ssh_batch $(printf %q "$TARGET_HOST") \"rm -f -- $(printf %q "$rtmp")\""
		scp_run "$backend_tgz" "$TARGET_HOST:$rtmp"
		ssh_run -T "$TARGET_HOST" "sudo -n $INSTALLED_BIN release backend install $(printf %q "$rtmp") $(printf %q "$rel") 5"
	fi
	if [ -n "$frontend_tgz" ]; then
		step "Deploying frontend $rel to $TARGET_HOST"
		local rtmp
		rtmp=$(ssh_batch "$TARGET_HOST" 'mktemp /tmp/frontend-release.XXXXXX')
		[[ $rtmp =~ ^/tmp/frontend-release\.[A-Za-z0-9]+$ ]] || die "$EX_ERR" "unexpected remote temp path: $rtmp"
		register_cleanup "ssh_batch $(printf %q "$TARGET_HOST") \"rm -f -- $(printf %q "$rtmp")\""
		scp_run "$frontend_tgz" "$TARGET_HOST:$rtmp"
		ssh_run -T "$TARGET_HOST" "sudo -n $INSTALLED_BIN release frontend install $(printf %q "$rtmp") $(printf %q "$rel") 5"
	fi
	ok "Deployment complete ($rel)"
	if [ "$announce" = 1 ]; then
		_post_deploy_announce
	fi
}

# --- default one-command ship flow ----------------------------------------

_is_shippable_path() {
	local half=$1 path=$2
	case $path in
	*.md) return 1 ;;
	"$half"/deploy/*|"$half"/docs/*|"$half"/scripts/*) return 1 ;;
	"$half"/*) return 0 ;;
	*) return 1 ;;
	esac
}

_is_sync_path() {
	case $1 in
	deploy.sh|backend/deploy/*|frontend/deploy/*) return 0 ;;
	*) return 1 ;;
	esac
}

_half_has_changes() {
	local half=$1 base_sha=$2 path
	while IFS= read -r path; do
		[ -n "$path" ] || continue
		_is_shippable_path "$half" "$path" && return 0
	done < <(
		if [ -n "$base_sha" ]; then
			git diff --name-only "$base_sha" HEAD -- "$half" 2>/dev/null || true
		fi
		git diff --name-only HEAD -- "$half" 2>/dev/null || true
		git ls-files --others --exclude-standard -- "$half" 2>/dev/null || true
	)
	return 1
}

_sync_files_changed() {
	local b_sha=$1 f_sha=$2 path
	while IFS= read -r path; do
		[ -n "$path" ] || continue
		_is_sync_path "$path" && return 0
	done < <(
		[ -n "$b_sha" ] && git diff --name-only "$b_sha" HEAD -- deploy.sh backend/deploy 2>/dev/null || true
		[ -n "$f_sha" ] && git diff --name-only "$f_sha" HEAD -- deploy.sh frontend/deploy 2>/dev/null || true
		git diff --name-only HEAD -- deploy.sh backend/deploy frontend/deploy 2>/dev/null || true
		git ls-files --others --exclude-standard -- deploy.sh backend/deploy frontend/deploy 2>/dev/null || true
	)
	return 1
}

_valid_commit_title() {
	local title=$1
	local types='feat|fix|perf|refactor|style|docs|test|build|ci|chore|revert'
	[[ $title =~ ^(Merge|Revert|fixup!|squash!) ]] || [[ $title =~ ^($types)(\([a-z0-9._/-]+\))?!?:\ [^[:space:]] ]]
}

cmd_ship() {
	local target="" announce=1 commit_msg=""
	while [ $# -gt 0 ]; do
		case $1 in
		backend|frontend|both)
			[ -z "$target" ] || die "$EX_USAGE" "usage: ./deploy.sh [backend|frontend|both] [--no-announce] [-m MSG]"
			target=$1; shift ;;
		--no-announce) announce=0; shift ;;
		-m|--message)
			commit_msg=${2:-}
			[ -n "$commit_msg" ] || die "$EX_USAGE" "$1 requires a commit message"
			shift 2 ;;
		*) die "$EX_USAGE" "usage: ./deploy.sh [backend|frontend|both] [--no-announce] [-m MSG]" ;;
		esac
	done

	local repo
	repo=$(repo_root)
	cd "$repo"

	if is_vps_local; then
		cmd_deploy "${target:-both}" $([ "$announce" = 0 ] && echo --no-announce || true)
		return 0
	fi

	local branch
	branch=$(git symbolic-ref --short HEAD 2>/dev/null || true)
	[ "$branch" = main ] || die "$EX_ENV" "switch to 'main' before shipping (currently on '${branch:-detached HEAD}')"

	git fetch -q origin main || die "$EX_ENV" "failed to fetch origin/main"
	if ! git merge-base --is-ancestor origin/main HEAD 2>/dev/null; then
		die "$EX_ENV" "local main is behind origin/main; run 'git pull --rebase' first"
	fi

	resolve_host

	# Read live release SHAs and deployed script hash in one SSH call.
	local remote_info b_sha="" f_sha="" have_bin="" sudo_ok=""
	remote_info=$(ssh_batch "$TARGET_HOST" '
		b=$([ -L /opt/diana/bin ] && basename "$(dirname "$(readlink -f /opt/diana/bin)")" || true)
		f=$([ -L /opt/cozynet/current ] && basename "$(readlink -f /opt/cozynet/current)" || true)
		h=$(sha256sum /usr/local/sbin/diana-deploy 2>/dev/null | cut -d" " -f1 || true)
		s=$(sudo -n /usr/local/sbin/diana-deploy release backend status >/dev/null 2>&1 && echo ok || echo no)
		printf "%s\n%s\n%s\n%s\n" "${b##*-}" "${f##*-}" "$h" "$s"
	') || die "$EX_ENV" "cannot reach $TARGET_HOST over SSH"
	b_sha=$(printf '%s\n' "$remote_info" | sed -n '1p')
	f_sha=$(printf '%s\n' "$remote_info" | sed -n '2p')
	have_bin=$(printf '%s\n' "$remote_info" | sed -n '3p')
	sudo_ok=$(printf '%s\n' "$remote_info" | sed -n '4p')

	[ -n "$b_sha" ] && git cat-file -e "${b_sha}^{commit}" 2>/dev/null || b_sha=""
	[ -n "$f_sha" ] && git cat-file -e "${f_sha}^{commit}" 2>/dev/null || f_sha=""

	local need_sync=0 want_bin
	want_bin=$(sha256sum "$repo/deploy.sh" | cut -d' ' -f1)
	if [ "$want_bin" != "$have_bin" ] || [ "$sudo_ok" != ok ] || _sync_files_changed "$b_sha" "$f_sha"; then
		need_sync=1
	fi

	if [ -z "$target" ]; then
		local b_changed=0 f_changed=0
		local b_base=${b_sha:-origin/main} f_base=${f_sha:-origin/main}
		_half_has_changes backend "$b_base" && b_changed=1
		_half_has_changes frontend "$f_base" && f_changed=1
		if [ "$b_changed" = 1 ] && [ "$f_changed" = 1 ]; then
			target=both
		elif [ "$b_changed" = 1 ]; then
			target=backend
		elif [ "$f_changed" = 1 ]; then
			target=frontend
		else
			target=none
		fi
	fi

	local dirty=0 ahead=0
	[ -n "$(git status --porcelain)" ] && dirty=1
	ahead=$(git rev-list --count origin/main..HEAD 2>/dev/null || echo 0)

	local plan=()
	[ "$dirty" = 1 ] && plan+=("commit")
	{ [ "$dirty" = 1 ] || [ "$ahead" -gt 0 ]; } && plan+=("push main")
	[ "$need_sync" = 1 ] && plan+=("sync VPS")
	if [ "$target" != none ]; then
		plan+=("deploy $target")
		[ "$announce" = 1 ] && plan+=("announce")
	fi

	if [ "${#plan[@]}" -eq 0 ]; then
		ok "Everything is already committed, pushed, synced, and live on $TARGET_HOST."
		return 0
	fi

	local plan_str=${plan[0]} item
	for item in "${plan[@]:1}"; do
		plan_str+=" -> $item"
	done
	step "Ship plan ($TARGET_HOST): $plan_str"

	if [ "$dirty" = 1 ]; then
		git status -sb
		if [ -z "$commit_msg" ]; then
			need_terminal
			while true; do
				read -er -p "Commit message (e.g. fix(frontend): ...): " commit_msg
				commit_msg=$(trim_input "$commit_msg")
				[ -n "$commit_msg" ] || die "$EX_USAGE" "aborted (empty commit message)"
				if _valid_commit_title "$commit_msg"; then
					break
				fi
				warn 'Use Conventional Commits, e.g. "fix(ui): keep avatar squircle on hover"'
			done
		else
			_valid_commit_title "$commit_msg" || die "$EX_USAGE" 'Commit message must follow Conventional Commits (e.g. "fix(ui): ...")'
		fi
		step "Committing changes"
		git add -A
		git commit -m "$commit_msg"
	fi

	ahead=$(git rev-list --count origin/main..HEAD 2>/dev/null || echo 0)
	if [ "$ahead" -gt 0 ]; then
		step "Pushing to origin/main"
		git push origin main
	fi

	if [ "$need_sync" = 1 ]; then
		cmd_sync
	fi

	if [ "$target" = none ]; then
		ok "No backend or frontend code changes to deploy."
		return 0
	fi

	if [ "$announce" = 0 ]; then
		cmd_deploy "$target" --no-announce
	else
		cmd_deploy "$target"
	fi
}

# --- GitHub release & Discord webhook announcement ------------------------

_discord_webhook_file() {
	printf '%s/cozynet/discord-webhook' "${XDG_CONFIG_HOME:-$HOME/.config}"
}

is_discord_webhook() {
	[[ $1 =~ ^https://(ptb\.|canary\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9._-]+(/github)?$ ]] || {
		echo "must be a valid Discord webhook URL (https://discord.com/api/webhooks/...)"
		return 1
	}
}

_resolve_discord_webhook() {
	local url=${DISCORD_RELEASE_WEBHOOK_URL:-}
	if [ -z "$url" ]; then
		local f
		f=$(_discord_webhook_file)
		if [ -f "$f" ]; then
			url=$(tr -d '\r\n' < "$f")
		fi
	fi
	if [ -z "$url" ]; then
		url=$(git config --local cozynet.discordWebhook 2>/dev/null || true)
	fi
	printf '%s' "${url%/github}"
}

_mask_discord_webhook() {
	local u=${1%/github}
	printf '%s/...' "${u%/*}"
}

_config_discord() {
	local clear=0 webhook=""
	while [ $# -gt 0 ]; do
		case $1 in
		--clear) clear=1; shift ;;
		-*) die "$EX_USAGE" "usage: deploy.sh config discord [<webhook-url>|--clear]" ;;
		*)
			[ -z "$webhook" ] || die "$EX_USAGE" "usage: deploy.sh config discord [<webhook-url>|--clear]"
			webhook=$(trim_input "$1"); shift ;;
		esac
	done

	local f
	f=$(_discord_webhook_file)
	if [ "$clear" = 1 ]; then
		rm -f "$f"
		git config --local --unset cozynet.discordWebhook 2>/dev/null || true
		ok "Cleared saved Discord release webhook"
		return 0
	fi

	if [ -z "$webhook" ]; then
		local existing
		existing=$(_resolve_discord_webhook)
		if [ -n "$existing" ]; then
			info "Discord webhook: $(_mask_discord_webhook "$existing") ($f)"
		else
			info "Discord webhook: not configured"
			note "Set with: ./deploy.sh config discord <webhook-url>"
		fi
		return 0
	fi

	local why
	why=$(is_discord_webhook "$webhook") || die "$EX_USAGE" "${why:-invalid Discord webhook URL}"
	webhook=${webhook%/github}

	install -d -m 700 "$(dirname "$f")"
	(umask 077 && printf '%s\n' "$webhook" > "$f")
	chmod 600 "$f"
	ok "Saved Discord webhook ($(_mask_discord_webhook "$webhook")) to $f"
}

_github_repo_slug() {
	local remote slug
	remote=$(git remote get-url origin 2>/dev/null || true)
	slug=$(printf '%s' "$remote" | sed -E 's#^(git@github\.com:|https?://github\.com/)##; s#\.git$##')
	if [[ $slug =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
		printf '%s' "$slug"
	else
		printf 'PolarisPyra/Cozynet'
	fi
}

_commit_ships() {
	local commit=$1 path
	while IFS= read -r path; do
		[ -n "$path" ] || continue
		case $path in
		*.md) continue ;;
		frontend/deploy/*|frontend/docs/*|frontend/scripts/*) continue ;;
		backend/deploy/*|backend/docs/*|backend/scripts/*) continue ;;
		frontend/*|backend/*) return 0 ;;
		esac
	done < <(git show --format= --name-only "$commit")
	return 1
}

_post_discord_webhook() {
	local webhook=${1%/github} text=$2
	is_discord_webhook "$webhook" >/dev/null || die "$EX_USAGE" "invalid Discord webhook URL"
	command -v jq >/dev/null 2>&1 || die "$EX_ENV" "jq is required to post Discord announcements"
	command -v curl >/dev/null 2>&1 || die "$EX_ENV" "curl is required to post Discord announcements"

	local payload
	payload=$(mktemp /tmp/diana-discord.XXXXXX)
	chmod 600 "$payload"
	register_cleanup "rm -f -- $(printf %q "$payload")"
	jq -n --arg text "$text" '{content: $text, allowed_mentions: {parse: []}}' > "$payload"

	# Pass the webhook URL via stdin curl config so the secret never appears in argv.
	printf 'url = "%s"\n' "$webhook" |
		curl -fsS --max-time 30 -K - -H 'Content-Type: application/json' --data-binary "@$payload" >/dev/null
}

cmd_announce() {
	local tag="" dry_run=0 since="" sha_ref="HEAD" notes_arg="" force=0
	while [ $# -gt 0 ]; do
		case $1 in
		--dry-run) dry_run=1; shift ;;
		--force)   force=1; shift ;;
		--since)   since=${2:-}; [ -n "$since" ] || die "$EX_USAGE" "--since requires a ref"; shift 2 ;;
		--sha)     sha_ref=${2:-}; [ -n "$sha_ref" ] || die "$EX_USAGE" "--sha requires a ref"; shift 2 ;;
		--notes)   notes_arg=${2:-}; [ -n "$notes_arg" ] || die "$EX_USAGE" "--notes requires a file"; shift 2 ;;
		-*)        die "$EX_USAGE" "usage: deploy.sh announce [tag] [--dry-run] [--since REF] [--sha REF] [--notes FILE] [--force]" ;;
		*)
			[ -z "$tag" ] || die "$EX_USAGE" "unexpected argument: $1"
			tag=$1; shift ;;
		esac
	done

	local repo repo_slug webhook
	repo=$(repo_root)
	cd "$repo"
	repo_slug=$(_github_repo_slug)
	webhook=$(_resolve_discord_webhook)

	if [ "$dry_run" = 0 ] && [ -z "$webhook" ]; then
		die "$EX_ENV" "Discord webhook not configured; run: ./deploy.sh config discord <webhook-url> (or set DISCORD_RELEASE_WEBHOOK_URL)"
	fi

	# Re-announce an existing GitHub release tag.
	if [ -n "$tag" ]; then
		command -v gh >/dev/null 2>&1 || die "$EX_ENV" "gh CLI is required to look up releases"
		local url
		url=$(gh release view "$tag" --repo "$repo_slug" --json url --jq .url) ||
			die "$EX_ERR" "GitHub release '$tag' not found in $repo_slug"
		local msg="New release: Cozynet $tag is out. $url"
		if [ "$dry_run" = 1 ]; then
			step "Dry run (existing tag $tag)"
			printf '%s\n' "$msg"
			return 0
		fi
		step "Announcing Cozynet $tag on Discord"
		_post_discord_webhook "$webhook" "$msg"
		ok "Announced Cozynet $tag on Discord ($url)"
		return 0
	fi

	git fetch -q --tags origin || warn "Could not fetch tags from origin; using local tags"

	local sha
	sha=$(git rev-parse "${sha_ref}^{commit}" 2>/dev/null) || die "$EX_USAGE" "invalid commit ref: $sha_ref"

	if [ "$dry_run" = 0 ]; then
		command -v gh >/dev/null 2>&1 || die "$EX_ENV" "gh CLI is required to publish GitHub releases"
		git fetch -q origin main 2>/dev/null || true
		if ! git branch -r --contains "$sha" 2>/dev/null | grep -q .; then
			die "$EX_ENV" "commit ${sha:0:7} is not pushed to origin yet; run 'git push' first, then './deploy.sh announce'"
		fi
	fi

	local tags previous
	tags=$(git tag -l | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V || true)
	if [ -n "$since" ]; then
		previous=$since
	else
		previous=$(printf '%s\n' "$tags" | tail -n 1)
	fi
	[ -n "$previous" ] || die "$EX_ENV" "no previous YY.M.N tag found; pass --since <commit> for the first release"

	if git merge-base --is-ancestor "$sha" "$previous" 2>/dev/null; then
		info "${sha:0:7} is already in $previous; nothing new to release."
		return 0
	fi

	local month last_n next_n version
	month=$(date -u +%y.%-m.)
	last_n=$(printf '%s\n' "$tags" | awk -v p="$month" 'index($0, p) == 1 { split($0, a, "."); if (a[3] + 0 > max) { max = a[3] + 0; found = 1 } } END { if (found) print max }')
	if [ -n "$last_n" ]; then
		next_n=$((last_n + 1))
	else
		next_n=0
	fi
	version="${month}${next_n}"

	local notes_file
	notes_file=$(mktemp /tmp/diana-notes.XXXXXX)
	register_cleanup "rm -f -- $(printf %q "$notes_file")"

	if [ -n "$notes_arg" ]; then
		[ -f "$notes_arg" ] || die "$EX_USAGE" "notes file not found: $notes_arg"
		cat "$notes_arg" > "$notes_file"
	else
		local commits=() c ships_any=0
		while IFS= read -r c; do
			[ -n "$c" ] && commits+=("$c")
		done < <(git rev-list --reverse --no-merges "${previous}..${sha}")

		[ "${#commits[@]}" -gt 0 ] || {
			info "No non-merge commits between $previous and ${sha:0:7}; nothing to release."
			return 0
		}

		for c in "${commits[@]}"; do
			if _commit_ships "$c"; then
				ships_any=1
				break
			fi
		done
		if [ "$ships_any" = 0 ] && [ "$force" = 0 ]; then
			info "Nothing player-facing changed since $previous; commits wait for the next release (pass --force to override)."
			return 0
		fi

		{
			printf "## What's Changed\n"
			local subj
			for c in "${commits[@]}"; do
				subj=$(git show -s --format=%s "$c")
				subj=${subj// \[skip ci\]/}
				printf '* %s in https://github.com/%s/commit/%s\n' "$subj" "$repo_slug" "$c"
			done
		} > "$notes_file"
	fi

	printf '\n\n**Full Changelog**: https://github.com/%s/compare/%s...%s\n' "$repo_slug" "$previous" "$version" >> "$notes_file"

	if [ "$dry_run" = 1 ]; then
		step "Dry run: Cozynet $version"
		cat "$notes_file"
		printf '\nDiscord post:\n  New release: Cozynet %s is out. https://github.com/%s/releases/tag/%s\n' "$version" "$repo_slug" "$version"
		return 0
	fi

	step "Publishing GitHub release Cozynet $version"
	git push -q origin "${sha}:refs/tags/${version}"
	gh release create "$version" --repo "$repo_slug" --verify-tag --latest \
		--title "Cozynet $version" --notes-file "$notes_file"
	local url
	url=$(gh release view "$version" --repo "$repo_slug" --json url --jq .url)

	step "Announcing Cozynet $version on Discord"
	_post_discord_webhook "$webhook" "New release: Cozynet $version is out. $url"
	ok "Published Cozynet $version and announced on Discord ($url)"
}

_post_deploy_announce() {
	local webhook
	webhook=$(_resolve_discord_webhook)
	if [ -z "$webhook" ]; then
		info "Discord webhook not configured; skipping release announcement (set with: ./deploy.sh config discord <webhook-url>)"
		return 0
	fi
	if ! command -v gh >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1; then
		warn "gh and jq are required for release announcements; skipping (run: ./deploy.sh announce)"
		return 0
	fi
	if ! git diff --quiet -- frontend backend || ! git diff --cached --quiet -- frontend backend; then
		warn "Working tree has uncommitted changes in frontend/ or backend/; skipping auto-release. Commit, push, and run: ./deploy.sh announce"
		return 0
	fi
	git fetch -q origin main 2>/dev/null || true
	local sha
	sha=$(git rev-parse HEAD 2>/dev/null || true)
	if [ -z "$sha" ] || ! git branch -r --contains "$sha" 2>/dev/null | grep -q .; then
		warn "Current commit (${sha:0:7}) is not pushed to origin yet; skipping auto-release. Run: git push && ./deploy.sh announce"
		return 0
	fi
	if ! ( cmd_announce ); then
		warn "Deploy succeeded, but publishing/announcing the release failed. Retry with: ./deploy.sh announce"
	fi
}

# --- versions & rollback --------------------------------------------------

_list_releases_cmd() {
	local t=$1
	if [ "$t" = backend ]; then
		cat <<'EOF'
cur=$([ -L /opt/diana/bin ] && basename "$(dirname "$(readlink -f /opt/diana/bin)")" || true)
echo "current: ${cur:-none}"
if [ -d /opt/diana/releases ]; then
	for r in $(ls -1 /opt/diana/releases | sort); do
		[ "$r" = "$cur" ] && echo "  * $r" || echo "    $r"
	done
fi
EOF
	else
		cat <<'EOF'
cur=$([ -L /opt/cozynet/current ] && basename "$(readlink -f /opt/cozynet/current)" || true)
echo "current: ${cur:-none}"
if [ -d /opt/cozynet/releases ]; then
	for r in $(ls -1 /opt/cozynet/releases | sort); do
		[ "$r" = "$cur" ] && echo "  * $r" || echo "    $r"
	done
fi
EOF
	fi
}

cmd_versions() {
	local target=${1:-both}
	[[ $target == both || $target == backend || $target == frontend ]] ||
		die "$EX_USAGE" "usage: deploy.sh versions [backend|frontend|both]"
	local targets=()
	[ "$target" = both ] && targets=(backend frontend) || targets=("$target")

	local t cmd_str
	if is_vps_local; then
		for t in "${targets[@]}"; do
			step "$t releases (local)"
			cmd_str=$(_list_releases_cmd "$t")
			bash -c "$cmd_str"
		done
		return 0
	fi
	resolve_host
	for t in "${targets[@]}"; do
		step "$t releases ($TARGET_HOST)"
		cmd_str=$(_list_releases_cmd "$t")
		ssh_batch "$TARGET_HOST" "$cmd_str"
	done
}

cmd_rollback() {
	local target=${1:-both}
	[[ $target == both || $target == backend || $target == frontend ]] ||
		die "$EX_USAGE" "usage: deploy.sh rollback [backend|frontend|both]"
	local targets=()
	[ "$target" = both ] && targets=(frontend backend) || targets=("$target")

	if [ "$ASSUME_YES" != 1 ]; then
		need_terminal
		local go
		ask_yes go "Roll back $target to the previous release" no
		[ "$go" = yes ] || { echo "Aborted."; return 0; }
	fi

	local t
	if is_vps_local; then
		for t in "${targets[@]}"; do
			step "Rolling back $t (local)"
			if [ "$(id -u)" = 0 ]; then
				"$INSTALLED_BIN" release "$t" rollback
			else
				sudo "$INSTALLED_BIN" release "$t" rollback
			fi
		done
		return 0
	fi
	resolve_host
	_ensure_remote_synced
	for t in "${targets[@]}"; do
		step "Rolling back $t ($TARGET_HOST)"
		ssh_run -T "$TARGET_HOST" "sudo -n $INSTALLED_BIN release $t rollback"
	done
}

# --- service management ---------------------------------------------------

cmd_service() {
	local action=${1:-status} target=${2:-all}
	[[ $action =~ ^(start|stop|restart|reload|status)$ ]] ||
		die "$EX_USAGE" "usage: deploy.sh service <start|stop|restart|reload|status> [diana|cozynet|nginx|postgresql|all]"
	local svcs=()
	case $target in
	all)                        svcs=(diana cozynet nginx postgresql) ;;
	diana|cozynet|nginx|postgresql) svcs=("$target") ;;
	*) die "$EX_USAGE" "unknown service '$target' (use: diana, cozynet, nginx, postgresql, all)" ;;
	esac

	if [ "$action" = stop ] && [ "$ASSUME_YES" != 1 ]; then
		need_terminal
		local go
		ask_yes go "Stop service(s): ${svcs[*]}" no
		[ "$go" = yes ] || { echo "Aborted."; return 0; }
	fi

	local sudo_pfx="sudo "
	if is_vps_local; then
		[ "$action" != status ] && ensure_root_local service "$action" "$target"
		[ "$(id -u)" = 0 ] && sudo_pfx=""
	fi

	local cmd_str
	if [ "$action" = status ]; then
		cmd_str="for s in ${svcs[*]}; do printf '%-12s %s\n' \"\$s\" \"\$(systemctl is-active \$s 2>/dev/null || true)\"; done"
	else
		cmd_str="${sudo_pfx}systemctl $action ${svcs[*]} && for s in ${svcs[*]}; do printf '%-12s %s\n' \"\$s\" \"\$(systemctl is-active \$s 2>/dev/null || true)\"; done"
	fi

	if is_vps_local; then
		bash -c "$cmd_str"
	else
		resolve_host
		if [ "$action" = status ]; then
			ssh_batch "$TARGET_HOST" "$cmd_str"
		else
			ssh_tty "$TARGET_HOST" "$cmd_str"
		fi
	fi
}

# --- configuration & HTTPS management -------------------------------------

_config_https_remote() {
	need_terminal
	local repo
	repo=$(repo_root)
	cd "$repo"

	local title_domain=${TITLE_DOMAIN:-}
	local matching_domain=${MATCHING_DOMAIN:-}
	local certbot_email=${CERTBOT_EMAIL:-}
	local challenge=${CHALLENGE:-}

	step "Diana HTTPS Title Server Setup"
	note "Ensure a DNS-only (grey cloud / unproxied) A record points your title domain at the VPS IP."
	echo

	while [ -z "$title_domain" ] || ! is_domain "${title_domain,,}" >/dev/null 2>&1; do
		[ -n "$title_domain" ] && warn "Must be a lowercase domain name (not an IP)."
		read -er -p "Title domain (e.g. title.yourdomain.tld): " title_domain
		title_domain=$(trim_input "${title_domain,,}")
	done
	if [ -z "$matching_domain" ] && [ "$ASSUME_YES" != 1 ]; then
		read -er -p "Optional separate IDAC matching domain (Enter to share $title_domain): " matching_domain
		matching_domain=$(trim_input "${matching_domain,,}")
	fi
	while [ -n "$matching_domain" ] && ! is_domain "${matching_domain,,}" >/dev/null 2>&1; do
		warn "Must be a valid domain name (or blank to skip)."
		read -er -p "Optional separate IDAC matching domain (Enter to skip): " matching_domain
		matching_domain=$(trim_input "${matching_domain,,}")
	done
	[ "$matching_domain" != "$title_domain" ] || matching_domain=""

	while [ -z "$certbot_email" ] || ! is_email "$certbot_email" >/dev/null 2>&1; do
		[ -n "$certbot_email" ] && warn "Enter a valid email address for Let's Encrypt."
		read -er -p "Email for Let's Encrypt: " certbot_email
		certbot_email=$(trim_input "$certbot_email")
	done

	if [ -z "$challenge" ]; then
		if [ "$ASSUME_YES" = 1 ]; then
			challenge=http
		else
			echo "Certificate challenge method:"
			echo "  1) HTTP-01 standalone (recommended: ~5s Diana restart, no API token)"
			echo "  2) Cloudflare DNS-01 (zero downtime, requires Zone:DNS:Edit API token)"
			local choice
			read -er -p "Choose [1/2] (default 1): " choice
			case "$(trim_input "${choice:-1}")" in
				1|http)       challenge=http ;;
				2|cloudflare) challenge=cloudflare ;;
				*)            die "$EX_USAGE" "invalid choice" ;;
			esac
		fi
	fi
	[[ $challenge == http || $challenge == cloudflare ]] || die "$EX_USAGE" "CHALLENGE must be http or cloudflare"

	local cf_token=${CF_TOKEN:-}
	if [ "$challenge" = cloudflare ] && [ -z "$cf_token" ]; then
		read -r -s -p "Cloudflare API token (Zone:DNS:Edit): " cf_token
		echo
		cf_token=$(trim_input "$cf_token")
		[ -n "$cf_token" ] || die "$EX_USAGE" "Cloudflare API token cannot be empty"
	fi

	echo
	note "Title domain:    $title_domain"
	note "Matching domain: ${matching_domain:-(shared with $title_domain)}"
	note "Certbot email:   $certbot_email"
	note "Challenge:       $challenge"
	if [ "$ASSUME_YES" != 1 ]; then
		local confirm
		ask_yes confirm "Proceed with HTTPS setup" no
		[ "$confirm" = yes ] || { echo "Aborted."; return 0; }
	fi

	local https_script
	read -r -d '' https_script <<'REMOTE' || true
set -euo pipefail
tmp=$1; title_domain=$2; matching_domain=$3; email=$4; challenge=$5; assume_yes=$6
domains=("$title_domain")
[ -n "$matching_domain" ] && domains+=("$matching_domain")

# 1. Pre-flight DNS check
vps_ip=$(curl -4fsS --max-time 10 https://api.ipify.org 2>/dev/null || curl -4fsS --max-time 10 https://ifconfig.me 2>/dev/null || true)
if [ -n "$vps_ip" ]; then
	for d in "${domains[@]}"; do
		resolved=$(getent ahostsv4 "$d" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' | sed 's/ $//')
		if [ "$resolved" != "$vps_ip" ]; then
			echo "WARNING: $d resolves to '${resolved:-<none>}', expected VPS IP '$vps_ip'." >&2
			if [ "$assume_yes" != 1 ]; then
				read -r -p "Continue anyway? [y/N] " ans
				[[ ${ans,,} == y || ${ans,,} == yes ]] || exit 2
			fi
		fi
	done
fi

# 2. Install certbot if needed
need_pkgs=()
command -v certbot >/dev/null 2>&1 || need_pkgs+=(certbot)
if [ "$challenge" = cloudflare ]; then
	dpkg -s python3-certbot-dns-cloudflare >/dev/null 2>&1 || need_pkgs+=(python3-certbot-dns-cloudflare)
fi
if [ ${#need_pkgs[@]} -gt 0 ]; then
	DEBIAN_FRONTEND=noninteractive apt-get update -qq
	DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need_pkgs[@]}"
fi

# 3. Install latest diana-deploy and refresh Cloudflare snippets first
install -o root -g root -m 755 "$tmp/deploy.sh" /usr/local/sbin/diana-deploy
/usr/local/sbin/diana-deploy --local config cloudflare-ips

# 4. Issue or expand Let's Encrypt certificate
cert_dir="/etc/letsencrypt/live/$title_domain"
cert_args=(certonly --non-interactive --agree-tos --email "$email" --cert-name "$title_domain" --expand)
for d in "${domains[@]}"; do cert_args+=(-d "$d"); done

if [ "$challenge" = cloudflare ]; then
	install -d -o root -g root -m 700 /etc/letsencrypt
	install -o root -g root -m 600 "$tmp/cloudflare.ini" /etc/letsencrypt/cloudflare.ini
	rm -f "$tmp/cloudflare.ini"
	certbot "${cert_args[@]}" --dns-cloudflare --dns-cloudflare-credentials /etc/letsencrypt/cloudflare.ini \
		--deploy-hook "systemctl reload nginx"
else
	diana_was_active=0
	systemctl is-active --quiet diana && diana_was_active=1
	restart_diana_on_err() { [ "$diana_was_active" = 1 ] && ! systemctl is-active --quiet diana && systemctl start diana || true; }
	trap restart_diana_on_err ERR
	certbot "${cert_args[@]}" --standalone --pre-hook "systemctl stop diana" --post-hook "systemctl start diana" \
		--deploy-hook "systemctl reload nginx"
	trap - ERR
fi
[ -f "$cert_dir/fullchain.pem" ] && [ -f "$cert_dir/privkey.pem" ] || { echo "Cert files missing in $cert_dir" >&2; exit 1; }

# 5. Install diana-title.conf and enforce cloudflare-only.conf in cozynet.conf (pure awk, with rollback)
server_names="$title_domain"
[ -n "$matching_domain" ] && server_names="$title_domain $matching_domain"
diana_conf=/etc/nginx/sites-available/diana-title.conf
diana_link=/etc/nginx/sites-enabled/diana-title.conf
cozynet_conf=/etc/nginx/sites-available/cozynet.conf
diana_bak=""; cozynet_bak=""; diana_link_existed=0
[ -f "$diana_conf" ] && { diana_bak=$(mktemp /tmp/diana-title.conf.bak.XXXXXX); cp -p "$diana_conf" "$diana_bak"; }
[ -L "$diana_link" ] && diana_link_existed=1
[ -f "$cozynet_conf" ] && { cozynet_bak=$(mktemp /tmp/cozynet.conf.bak.XXXXXX); cp -p "$cozynet_conf" "$cozynet_bak"; }

rollback_nginx() {
	[ -n "$diana_bak" ] && [ -f "$diana_bak" ] && mv -f "$diana_bak" "$diana_conf" || rm -f "$diana_conf"
	[ "$diana_link_existed" = 0 ] && rm -f "$diana_link"
	[ -n "$cozynet_bak" ] && [ -f "$cozynet_bak" ] && mv -f "$cozynet_bak" "$cozynet_conf"
}

sed -e "s|server_name title\.example\.com;|server_name ${server_names};|" \
    -e "s|title\.example\.com|${title_domain}|g" "$tmp/diana-title.conf" >"${diana_conf}.new"
chown root:root "${diana_conf}.new"; chmod 644 "${diana_conf}.new"
mv -f "${diana_conf}.new" "$diana_conf"
ln -sfn "$diana_conf" "$diana_link"

if [ -f "$cozynet_conf" ]; then
	awk '
		BEGIN { inc = "include /etc/nginx/snippets/cloudflare-only.conf;"; in_srv = 0; depth = 0; has_inc = 0; n = 0 }
		{
			if ($0 ~ /^[ \t]*#[ \t]*include[ \t]+\/etc\/nginx\/snippets\/cloudflare-only\.conf;[ \t]*$/) {
				sub(/#[ \t]*/, "")
			}
			if (!in_srv && $0 ~ /^[ \t]*server[ \t]*\{[ \t]*$/) {
				in_srv = 1; depth = 1; has_inc = 0; n = 1; buf[1] = $0; next
			}
			if (in_srv) {
				n++; buf[n] = $0
				if ($0 ~ /^[ \t]*include[ \t]+\/etc\/nginx\/snippets\/cloudflare-only\.conf;/) has_inc = 1
				s = $0; o = gsub(/\{/, "{", s); c = gsub(/\}/, "}", s); depth += (o - c)
				if (depth <= 0) {
					print buf[1]
					if (!has_inc) print "    " inc
					for (i = 2; i <= n; i++) print buf[i]
					in_srv = 0; n = 0
				}
				next
			}
			print
		}' "$cozynet_conf" >"${cozynet_conf}.new"
	chown root:root "${cozynet_conf}.new"; chmod 644 "${cozynet_conf}.new"
	mv -f "${cozynet_conf}.new" "$cozynet_conf"
fi

if ! nginx -t; then rollback_nginx; echo "nginx -t failed; rolled back" >&2; exit 4; fi
rm -f "${diana_bak:-}" "${cozynet_bak:-}"
systemctl reload nginx

# 6. Refresh ufw (now opens 443 publicly for direct cabinet TLS)
/usr/local/sbin/diana-deploy --local config cloudflare-ips

# 7. Atomically update core.yaml (and idac.yaml if matching_domain set) preserving comments
stamp=$(date -u +%Y%m%d-%H%M%S)
core_yaml=/opt/diana/config/core.yaml
idac_yaml=/opt/diana/config/idac.yaml
[ -f "$core_yaml" ] || { echo "Missing $core_yaml" >&2; exit 1; }
cp -p "$core_yaml" "${core_yaml}.bak.${stamp}"
chmod 640 "${core_yaml}.bak.${stamp}"

upsert_yaml() {
	local file=$1 sec=$2 key=$3 val=$4 t
	t=$(mktemp)
	[ -f "$file" ] || : >"$file"
	YAML_VALUE=$val awk -v s="$sec" -v k="$key" '
		BEGIN { in_sec = 0; seen_sec = 0; done = 0 }
		/^[A-Za-z0-9_.-]+:[ \t]*(#.*)?$/ {
			if (in_sec && !done) { print "  " k ": " ENVIRON["YAML_VALUE"]; done = 1 }
			in_sec = ($0 ~ "^" s ":[ \t]*(#.*)?$")
			if (in_sec) seen_sec = 1
			print; next
		}
		in_sec && !done && $0 ~ "^[ \t]+" k ":" {
			match($0, /^[ \t]+/); ind = substr($0, RSTART, RLENGTH)
			rest = ""; line = $0; sub("^[ \t]+" k ":[ \t]*", "", line)
			if (line ~ /^"/) { sub(/^"[^"]*"/, "", line); rest = line }
			else if (match(line, /[ \t]+#/)) rest = substr(line, RSTART)
			print ind k ": " ENVIRON["YAML_VALUE"] rest; done = 1; next
		}
		{ print }
		END {
			if (!seen_sec) { if (NR > 0) print ""; print s ":"; print "  " k ": " ENVIRON["YAML_VALUE"] }
			else if (in_sec && !done) { print "  " k ": " ENVIRON["YAML_VALUE"] }
		}' "$file" >"$t"
	cat "$t" >"$file"; rm -f "$t"
}

upsert_yaml "$core_yaml" server hostname "\"$title_domain\""
upsert_yaml "$core_yaml" server title_hostname "\"$title_domain\""
upsert_yaml "$core_yaml" server use_https True
upsert_yaml "$core_yaml" server is_using_proxy True
upsert_yaml "$core_yaml" server proxy_port 80
upsert_yaml "$core_yaml" server proxy_port_ssl 443
chown root:diana "$core_yaml"; chmod 640 "$core_yaml"

if [ -n "$matching_domain" ]; then
	upsert_yaml "$idac_yaml" server matching_domain "\"$matching_domain\""
	chown root:diana "$idac_yaml"; chmod 640 "$idac_yaml"
fi

# 8. Restart Diana and verify
systemctl restart diana
for _ in $(seq 1 20); do curl -fsS http://127.0.0.1/ >/dev/null 2>&1 && break; sleep 0.5; done
echo "=== Verification ==="
echo "  diana: $(systemctl is-active diana)"
echo "  nginx: $(systemctl is-active nginx)"
for d in "${domains[@]}"; do
	resp=$(curl -fsS --max-time 10 "https://${d}/" || true)
	echo "  https://${d}/ -> ${resp:-FAILED}"
done
echo "  core.yaml backup: ${core_yaml}.bak.${stamp}"
rm -rf -- "$tmp"
REMOTE

	if is_vps_local; then
		ensure_root_local config https
		local ltmp
		ltmp=$(mktemp -d /tmp/diana-https.XXXXXX)
		register_cleanup "rm -rf -- $(printf %q "$ltmp")"
		cp -f backend/deploy/nginx/diana-title.conf deploy.sh "$ltmp/"
		if [ -n "$cf_token" ]; then
			(umask 077; printf 'dns_cloudflare_api_token = %s\n' "$cf_token" >"$ltmp/cloudflare.ini")
		fi
		bash -c "$https_script" _ "$ltmp" "$title_domain" "$matching_domain" "$certbot_email" "$challenge" "$ASSUME_YES"
		return 0
	fi

	resolve_host
	local tmp
	tmp=$(ssh_run "$TARGET_HOST" 'mktemp -d /tmp/diana-https.XXXXXX')
	[[ $tmp =~ ^/tmp/diana-https\.[A-Za-z0-9]+$ ]] || die "$EX_ERR" "unexpected remote temp dir: $tmp"
	register_cleanup "ssh_batch $(printf %q "$TARGET_HOST") \"rm -rf -- $(printf %q "$tmp")\""
	scp_run backend/deploy/nginx/diana-title.conf deploy.sh "$TARGET_HOST:$tmp/"
	if [ -n "$cf_token" ]; then
		printf 'dns_cloudflare_api_token = %s\n' "$cf_token" |
			ssh_run "$TARGET_HOST" "umask 077 && cat > $(printf %q "$tmp/cloudflare.ini")"
	fi
	note "Running HTTPS setup on $TARGET_HOST (sudo prompts once)..."
	ssh_tty "$TARGET_HOST" "sudo bash -c $(printf %q "$https_script") _ $(printf %q "$tmp") $(printf %q "$title_domain") $(printf %q "$matching_domain") $(printf %q "$certbot_email") $(printf %q "$challenge") $(printf %q "$ASSUME_YES")"
	ok "HTTPS title server configured for $title_domain"
}

cmd_config() {
	local sub=${1:-show}; shift || true
	case $sub in
	https)          _config_https_remote "$@"; return ;;
	cloudflare-ips) cmd_cloudflare_ips "$@"; return ;;
	discord)        _config_discord "$@"; return ;;
	show|validate)  ;;
	*) die "$EX_USAGE" "usage: deploy.sh config <show|validate|https|cloudflare-ips|discord>" ;;
	esac

	local inspect_script
	read -r -d '' inspect_script <<'REMOTE' || true
set -euo pipefail
mode=$1
issues=0
core=/opt/diana/config/core.yaml
webenv=/etc/cozynet/cozynet.env
yaml_get() {
	awk -v s="$2" -v k="$3" '
		/^[^ #]/ { on = ($0 ~ "^" s ":") }
		on && $0 ~ "^  " k ":" {
			sub("^  " k ":[ \t]*", "")
			if (/^"/) { sub(/^"/, ""); sub(/".*$/, "") } else sub(/[ \t]*(#.*)?$/, "")
			print; exit
		}' "$1"
}
if [ "$mode" = show ]; then
	if [ -f "$core" ]; then
		echo "Diana ($core):"
		echo "  hostname:       $(yaml_get "$core" server hostname)"
		echo "  title_hostname: $(yaml_get "$core" server title_hostname)"
		echo "  use_https:      $(yaml_get "$core" server use_https)"
		echo "  is_using_proxy: $(yaml_get "$core" server is_using_proxy)"
		echo "  aimedb.enable:  $(yaml_get "$core" aimedb enable)"
		echo "  db.name:        $(yaml_get "$core" database name)"
	else
		echo "Diana: not installed"
	fi
	if [ -f /opt/diana/config/idac.yaml ]; then
		echo "  idac.matching:  $(yaml_get /opt/diana/config/idac.yaml server matching_domain)"
	fi
	if [ -f "$webenv" ]; then
		dom=$(sed -n 's/^DOMAIN=//p' "$webenv" | tail -n1 | tr -d "\"'\r")
		echo "Cozynet ($webenv): DOMAIN=${dom:-unset} (secrets redacted)"
	fi
	exit 0
fi

# validate mode
[ -f "$core" ] && echo "  OK   $core present" || { echo "  FAIL missing $core" >&2; issues=$((issues+1)); }
if [ -f "$core" ]; then
	perm=$(stat -c '%a %U:%G' "$core")
	[[ $perm == "640 root:diana" ]] && echo "  OK   $core perms ($perm)" || { echo "  FAIL $core perms ($perm, want 640 root:diana)" >&2; issues=$((issues+1)); }
fi
if [ -f "$webenv" ]; then
	perm=$(stat -c '%a %U:%G' "$webenv")
	[[ $perm == "600 root:root" ]] && echo "  OK   $webenv perms ($perm)" || { echo "  FAIL $webenv perms ($perm, want 600 root:root)" >&2; issues=$((issues+1)); }
	jwt_len=$({ grep -E '^[[:space:]]*JWT_SECRET=' "$webenv" || true; } | head -n1 | cut -d= -f2- | tr -d "\"'\r\n " | wc -c)
	[ "${jwt_len:-0}" -ge 32 ] && echo "  OK   JWT_SECRET length >= 32" || { echo "  FAIL JWT_SECRET missing or <32 chars" >&2; issues=$((issues+1)); }
fi
if command -v nginx >/dev/null 2>&1; then
	nginx -t >/dev/null 2>&1 && echo "  OK   nginx -t passed" || { echo "  FAIL nginx -t failed" >&2; issues=$((issues+1)); }
fi
[ "$issues" -eq 0 ] || exit 2
REMOTE

	if is_vps_local; then
		ensure_root_local config "$sub"
		bash -c "$inspect_script" _ "$sub"
	else
		resolve_host
		step "Config $sub ($TARGET_HOST)"
		ssh_tty "$TARGET_HOST" "sudo bash -c $(printf %q "$inspect_script") _ $(printf %q "$sub")"
	fi
}

# --- logs & health check --------------------------------------------------

cmd_logs() {
	local svc="" lines=80 follow=1 list_only=0
	while [ $# -gt 0 ]; do
		case $1 in
		--lines|-n)  lines=${2:-}; [[ $lines =~ ^[0-9]+$ ]] || die "$EX_USAGE" "invalid --lines: $lines"; shift 2 ;;
		--no-follow) follow=0; shift ;;
		--list|-l)   list_only=1; shift ;;
		-*)          die "$EX_USAGE" "unknown logs option: $1" ;;
		*)           svc=$1; shift ;;
		esac
	done

	local local_mode=0
	is_vps_local && local_mode=1
	[ "$local_mode" = 0 ] && resolve_host

	_logs_r() {
		if [ "$local_mode" = 1 ]; then bash -c "$1"
		else ssh_batch "$TARGET_HOST" "$1"
		fi
	}

	local -a diana_logs=() nginx_logs=()
	local f
	while IFS= read -r f; do
		[ -n "$f" ] && diana_logs+=("$f")
	done < <(_logs_r 'ls -1 /opt/diana/logs/*.log 2>/dev/null | xargs -r -n1 basename | sort' || true)
	while IFS= read -r f; do
		[ -n "$f" ] && nginx_logs+=("$f")
	done < <(_logs_r 'ls -1 /var/log/nginx/*.log 2>/dev/null | xargs -r -n1 basename | sort' || true)

	local -a units=(diana cozynet nginx postgresql diana-backup)

	if [ "$list_only" = 1 ]; then
		step "Systemd journals"
		printf '  %s\n' "${units[@]}"
		step "Diana logs (/opt/diana/logs)"
		if [ "${#diana_logs[@]}" -gt 0 ]; then
			printf '  diana:%s\n' "${diana_logs[@]}"
			echo "  diana:all"
		else
			note "(none found)"
		fi
		step "Nginx logs (/var/log/nginx)"
		if [ "${#nginx_logs[@]}" -gt 0 ]; then
			printf '  nginx:%s\n' "${nginx_logs[@]}"
			echo "  nginx:all"
		else
			note "(none found)"
		fi
		return 0
	fi

	# Interactive picker when no target is provided on a TTY.
	if [ -z "$svc" ]; then
		if [ -t 0 ] && [ -t 1 ] && [ "$ASSUME_YES" != 1 ]; then
			local -a items=()
			local idx=1
			step "Available logs (${TARGET_HOST:-local})"
			echo "  Systemd journals:"
			for f in "${units[@]}"; do
				printf '    %2d) %s\n' "$idx" "$f"
				items+=("$f")
				idx=$((idx + 1))
			done
			if [ "${#diana_logs[@]}" -gt 0 ]; then
				echo "  Diana (/opt/diana/logs):"
				for f in "${diana_logs[@]}"; do
					printf '    %2d) diana:%s\n' "$idx" "$f"
					items+=("diana:$f")
					idx=$((idx + 1))
				done
				printf '    %2d) diana:all\n' "$idx"
				items+=("diana:all")
				idx=$((idx + 1))
			fi
			if [ "${#nginx_logs[@]}" -gt 0 ]; then
				echo "  Nginx (/var/log/nginx):"
				for f in "${nginx_logs[@]}"; do
					printf '    %2d) nginx:%s\n' "$idx" "$f"
					items+=("nginx:$f")
					idx=$((idx + 1))
				done
				printf '    %2d) nginx:all\n' "$idx"
				items+=("nginx:all")
				idx=$((idx + 1))
			fi
			local pick
			read -er -p "Choose log [1-$((idx - 1)) or name] (default 1 = diana): " pick
			pick=$(trim_input "${pick:-1}")
			if [[ $pick =~ ^[0-9]+$ ]]; then
				(( pick >= 1 && pick < idx )) || die "$EX_USAGE" "invalid selection: $pick"
				svc=${items[$((pick - 1))]}
			else
				svc=$pick
			fi
		else
			svc=diana
		fi
	fi

	local sudo_pfx="sudo "
	[ "$local_mode" = 1 ] && [ "$(id -u)" = 0 ] && sudo_pfx=""
	local tail_flags="-n $lines"
	[ "$follow" = 1 ] && tail_flags="-n $lines -F"

	local cmd_str fname
	case $svc in
	diana|cozynet|nginx|postgresql|diana-backup)
		cmd_str="${sudo_pfx}journalctl -u $svc -n $lines --no-pager$([ "$follow" = 1 ] && echo ' -f')"
		;;
	nginx-title)
		cmd_str="${sudo_pfx}tail $tail_flags /var/log/nginx/diana-title.access.log"
		;;
	diana:all)
		cmd_str="${sudo_pfx}tail $tail_flags /opt/diana/logs/*.log"
		;;
	nginx:all)
		cmd_str="${sudo_pfx}tail $tail_flags /var/log/nginx/*.log"
		;;
	diana:*)
		fname=${svc#diana:}
		[[ $fname == *.log ]] || fname="$fname.log"
		[[ $fname =~ ^[A-Za-z0-9._-]+\.log$ ]] && [[ $fname != *..* ]] || die "$EX_USAGE" "invalid log filename: $fname"
		cmd_str="${sudo_pfx}tail $tail_flags /opt/diana/logs/$fname"
		;;
	nginx:*)
		fname=${svc#nginx:}
		[[ $fname == *.log ]] || fname="$fname.log"
		[[ $fname =~ ^[A-Za-z0-9._-]+\.log$ ]] && [[ $fname != *..* ]] || die "$EX_USAGE" "invalid log filename: $fname"
		cmd_str="${sudo_pfx}tail $tail_flags /var/log/nginx/$fname"
		;;
	*)
		# Allow shorthand names like `idac`, `core.log`, `cozynet.error.log` by matching discovered logs.
		fname=$svc
		[[ $fname == *.log ]] || fname="$fname.log"
		[[ $fname =~ ^[A-Za-z0-9._-]+\.log$ ]] && [[ $fname != *..* ]] ||
			die "$EX_USAGE" "unknown log target '$svc' (run: ./deploy.sh logs --list)"
		if printf '%s\n' "${diana_logs[@]}" | grep -qx "$fname"; then
			cmd_str="${sudo_pfx}tail $tail_flags /opt/diana/logs/$fname"
		elif printf '%s\n' "${nginx_logs[@]}" | grep -qx "$fname"; then
			cmd_str="${sudo_pfx}tail $tail_flags /var/log/nginx/$fname"
		else
			die "$EX_USAGE" "unknown log target '$svc' (run: ./deploy.sh logs --list)"
		fi
		;;
	esac

	if [ "$local_mode" = 1 ]; then
		bash -c "$cmd_str"
	else
		ssh_tty "$TARGET_HOST" "$cmd_str"
	fi
}

cmd_health() {
	local issues=0 local_mode=0
	is_vps_local && local_mode=1

	_r() {
		if [ "$local_mode" = 1 ]; then bash -c "$1"
		else ssh_batch "$TARGET_HOST" "$1"
		fi
	}

	if [ "$local_mode" = 0 ]; then
		resolve_host
		step "SSH & deployed master binary ($TARGET_HOST)"
		if ssh_batch "$TARGET_HOST" true 2>/dev/null; then
			ok "SSH connection to $TARGET_HOST (StrictHostKeyChecking=yes)"
		else
			fail "Cannot reach $TARGET_HOST via non-interactive SSH"
			exit "$EX_HEALTH"
		fi
		local repo want have
		repo=$(repo_root)
		want=$(sha256sum "$repo/deploy.sh" | cut -d' ' -f1)
		have=$(_r "sha256sum $INSTALLED_BIN 2>/dev/null | cut -d' ' -f1" || true)
		if [ "$want" = "$have" ]; then
			ok "$INSTALLED_BIN matches repo"
		else
			fail "$INSTALLED_BIN is missing or out of date (run: ./deploy.sh sync)"
			issues=$((issues + 1))
		fi
	else
		step "Local services & live releases"
	fi

	[ "$local_mode" = 0 ] && step "Services & live releases ($TARGET_HOST)"
	local svc state
	for svc in diana cozynet nginx postgresql diana-backup.timer; do
		state=$(_r "systemctl is-active $svc 2>/dev/null || true")
		if [ "$state" = active ]; then ok "$svc is active"; else fail "$svc is ${state:-unknown}"; issues=$((issues + 1)); fi
	done

	local bcur fcur
	bcur=$(_r '[ -L /opt/diana/bin ] && basename "$(dirname "$(readlink -f /opt/diana/bin)")" || true')
	fcur=$(_r '[ -L /opt/cozynet/current ] && basename "$(readlink -f /opt/cozynet/current)" || true')
	info "backend:  current: ${bcur:-none}"
	info "frontend: current: ${fcur:-none}"

	local web_dom title_dom match_dom tnames
	web_dom=$(_r "awk '/^[[:space:]]*server_name[[:space:]]+/ { gsub(/;/, \"\", \$2); if (\$2 !~ /^www\./) { print \$2; exit } }' /etc/nginx/sites-available/cozynet.conf 2>/dev/null || true")
	tnames=$(_r "awk '/^[[:space:]]*server_name[[:space:]]+/ { sub(/^[[:space:]]*server_name[[:space:]]+/, \"\"); sub(/;[[:space:]]*$/, \"\"); print; exit }' /etc/nginx/sites-available/diana-title.conf 2>/dev/null || true")
	title_dom=$(awk '{print $1}' <<<"$tnames")
	match_dom=$(awk '{print $2}' <<<"$tnames")

	step "TLS & public endpoints"
	if [ -n "$web_dom" ]; then
		check_tls_host "$web_dom" "Web UI" || issues=$((issues + 1))
	else
		info "Web domain not configured; skipping Web UI TLS check"
	fi
	if [ -n "$title_dom" ]; then
		check_tls_host "$title_dom" "Title server" || issues=$((issues + 1))
		local code p
		code=$(curl -s -m 8 -o /dev/null -w '%{http_code}' "http://$title_dom/" || true)
		[ "$code" = 200 ] && ok "ALL.Net / HTTP ($title_dom:80): 200" || { fail "ALL.Net / HTTP ($title_dom:80): ${code:-no answer}"; issues=$((issues + 1)); }
		code=$(curl -s -m 8 -o /dev/null -w '%{http_code}' "https://$title_dom/" || true)
		[ "$code" = 200 ] && ok "Title HTTPS ($title_dom:443): 200" || { fail "Title HTTPS ($title_dom:443): ${code:-no answer}"; issues=$((issues + 1)); }
		for p in "8443:Billing" "22345:AimeDB"; do
			if timeout 6 bash -c ": </dev/tcp/$title_dom/${p%%:*}" 2>/dev/null; then
				ok "${p#*:} ($title_dom:${p%%:*}): open"
			else
				fail "${p#*:} ($title_dom:${p%%:*}): closed"
				issues=$((issues + 1))
			fi
		done
		if check_udp_echo "$title_dom"; then
			ok "IDAC UDP echo ($title_dom:20001,20002): responding"
		else
			warn "IDAC UDP echo ($title_dom:20001,20002): no reply"
		fi
	else
		info "Title domain not configured; skipping title HTTPS checks"
	fi
	[ -n "$match_dom" ] && { check_tls_host "$match_dom" "IDAC matching" || issues=$((issues + 1)); }

	echo
	if [ "$issues" -eq 0 ]; then
		ok "All checks passed."
	else
		fail "$issues check(s) failed."
		exit "$EX_HEALTH"
	fi
}

# --- uninstallation with optional data preservation -----------------------

cmd_uninstall() {
	local keep_data=0
	while [ $# -gt 0 ]; do
		case $1 in
		--keep-data) keep_data=1; shift ;;
		-y|--yes)    ASSUME_YES=1; shift ;;
		*) die "$EX_USAGE" "usage: deploy.sh uninstall [--keep-data] [--yes]" ;;
		esac
	done

	local where="this server"
	if ! is_vps_local; then
		resolve_host
		where="$TARGET_HOST"
	fi

	step "Uninstall Diana & Cozynet ($where)"
	if [ "$keep_data" = 1 ]; then
		note "Mode: KEEP DATA (preserves /opt/diana/config, /opt/diana/cert, /opt/diana/device,"
		note "      /etc/cozynet, /var/backups/diana, and PostgreSQL database)."
	else
		warn "Mode: FULL PURGE (removes configs, certs, backups, users, AND drops the Diana database!)."
		note "Pass --keep-data to preserve configs, certificates, backups, and the database."
	fi

	if [ "$ASSUME_YES" != 1 ]; then
		need_terminal
		if [ "$keep_data" = 0 ]; then
			local keep_choice
			ask_yes keep_choice "Preserve configs, certs, backups, and database" yes
			[ "$keep_choice" = yes ] && keep_data=1
		fi
		local phrase
		read -er -p "Type UNINSTALL to proceed: " phrase
		[ "$(trim_input "$phrase")" = UNINSTALL ] || { echo "Aborted."; return 0; }
	fi

	local uninstall_script
	read -r -d '' uninstall_script <<'REMOTE' || true
set -euo pipefail
keep_data=$1

for svc in diana cozynet diana-backup.timer diana-backup.service; do
	systemctl disable --now "$svc" 2>/dev/null || true
done

rm -f /etc/systemd/system/diana.service \
      /etc/systemd/system/cozynet.service \
      /etc/systemd/system/diana-backup.service \
      /etc/systemd/system/diana-backup.timer \
      /etc/sudoers.d/diana-deploy \
      /etc/sudoers.d/release-helpers \
      /etc/sudoers.d/diana-release \
      /etc/cron.d/cloudflare-ips \
      /etc/logrotate.d/diana \
      /usr/local/sbin/diana-deploy \
      /usr/local/sbin/diana-release \
      /usr/local/sbin/cozynet-release \
      /usr/local/sbin/diana-backup \
      /usr/local/sbin/update-cloudflare-ips.sh
systemctl daemon-reload

rm -f /etc/nginx/sites-enabled/cozynet.conf \
      /etc/nginx/sites-enabled/diana-title.conf \
      /etc/nginx/sites-available/cozynet.conf \
      /etc/nginx/sites-available/diana-title.conf \
      /etc/nginx/snippets/cozynet-security-headers.conf \
      /etc/nginx/snippets/cloudflare-only.conf \
      /etc/nginx/conf.d/cloudflare-realip.conf
if command -v nginx >/dev/null 2>&1 && systemctl is-active --quiet nginx; then
	nginx -t && systemctl reload nginx || true
fi

rm -rf /opt/diana/releases /opt/diana/bin /opt/diana/data /opt/diana/logs /opt/cozynet /var/cache/cozynet-setup

if [ "$keep_data" = 0 ]; then
	core=/opt/diana/config/core.yaml
	dbname=aime; dbuser=aime
	if [ -f "$core" ]; then
		dbname=$(awk '/^database:/{on=1;next}/^[^ #]/{on=0}on&&/^  name:/{sub(/^  name:[ \t]*/,"");gsub(/"/,"");sub(/[ \t]*(#.*)?$/,"");print;exit}' "$core" || echo aime)
		dbuser=$(awk '/^database:/{on=1;next}/^[^ #]/{on=0}on&&/^  username:/{sub(/^  username:[ \t]*/,"");gsub(/"/,"");sub(/[ \t]*(#.*)?$/,"");print;exit}' "$core" || echo aime)
	fi
	if systemctl is-active --quiet postgresql; then
		[[ $dbname =~ ^[a-z_][a-z0-9_]*$ ]] && runuser -u postgres -- psql -X -c "DROP DATABASE IF EXISTS \"$dbname\" WITH (FORCE);" 2>/dev/null || true
		[[ $dbuser =~ ^[a-z_][a-z0-9_]*$ ]] && runuser -u postgres -- psql -X -c "DROP ROLE IF EXISTS \"$dbuser\";" 2>/dev/null || true
		runuser -u postgres -- psql -X -c 'DROP ROLE IF EXISTS cozynet;' 2>/dev/null || true
	fi
	rm -rf /opt/diana /etc/cozynet /etc/diana /var/backups/diana
	for u in diana cozynet cozynet-build; do
		id "$u" >/dev/null 2>&1 && userdel "$u" 2>/dev/null || true
	done
	echo "Full uninstall complete (all data purged)."
else
	echo "Uninstall complete (preserved /opt/diana/{config,cert,device}, /etc/cozynet, /var/backups/diana, and PostgreSQL DB)."
fi
REMOTE

	if is_vps_local; then
		ensure_root_local uninstall $([ "$keep_data" = 1 ] && echo --keep-data || true) --yes
		bash -c "$uninstall_script" _ "$keep_data"
	else
		ssh_tty "$TARGET_HOST" "sudo bash -c $(printf %q "$uninstall_script") _ $(printf %q "$keep_data")"
	fi
}

# --- interactive menu & CLI dispatch --------------------------------------

interactive_menu() {
	need_terminal
	local saved_host=${TARGET_HOST:-$(git config --local cozynet.host 2>/dev/null || true)}
	step "Diana / Cozynet Master Control (${saved_host:-local})"
	cat <<'MENU'
  1) health     Check SSH, binary drift, services, TLS, and game ports
  2) sync       Sync master binary, units, sudoers, and nginx to VPS
  3) deploy     Build, atomically deploy, and announce release
  4) announce   Publish GitHub release (YY.M.N) and post to Discord
  5) versions   Show installed and active releases
  6) rollback   Roll back to the previous release
  7) service    Start/stop/restart/reload/status services
  8) config     Inspect, validate, or configure HTTPS / Cloudflare IPs / Discord
  9) logs       Tail live service or game logs
 10) backup     Run a verified PostgreSQL backup
 11) install    Fresh Ubuntu/Debian VPS install or update
 12) harden     Harden OS, SSH, ufw defaults, unattended-upgrades, and Tailscale
 13) uninstall  Uninstall (with optional data preservation)
  q) quit
MENU
	local choice
	read -er -p "Choose an action: " choice
	case $(trim_input "$choice") in
	1|health|doctor) cmd_health ;;
	2|sync)          cmd_sync ;;
	3|deploy|update)
		local t; read -er -p "Target [both/backend/frontend] (default both): " t
		cmd_deploy "$(trim_input "${t:-both}")"
		;;
	4|announce)      cmd_announce ;;
	5|versions)      cmd_versions ;;
	6|rollback)
		local t; read -er -p "Target [both/backend/frontend] (default both): " t
		cmd_rollback "$(trim_input "${t:-both}")"
		;;
	7|service)
		local a s
		read -er -p "Action [status/restart/reload/start/stop] (default status): " a
		read -er -p "Service [all/diana/cozynet/nginx/postgresql] (default all): " s
		cmd_service "$(trim_input "${a:-status}")" "$(trim_input "${s:-all}")"
		;;
	8|config)
		local c; read -er -p "Config action [show/validate/https/cloudflare-ips/discord] (default show): " c
		cmd_config "$(trim_input "${c:-show}")"
		;;
	9|logs)          cmd_logs ;;
	10|backup)       cmd_backup ;;
	11|install)      cmd_install ;;
	12|harden)       cmd_harden ;;
	13|uninstall)    cmd_uninstall ;;
	q|Q|quit|"")     exit "$EX_OK" ;;
	*)               die "$EX_USAGE" "unknown selection: $choice" ;;
	esac
}

main() {
	while [ $# -gt 0 ]; do
		case $1 in
		--host)  TARGET_HOST=${2:-}; [ -n "$TARGET_HOST" ] || die "$EX_USAGE" "--host requires a value"; shift 2 ;;
		--local) FORCE_LOCAL=1; shift ;;
		-y|--yes) ASSUME_YES=1; shift ;;
		-h|--help) usage; exit "$EX_OK" ;;
		--no-announce|-m|--message) break ;;
		--) shift; break ;;
		-*) die "$EX_USAGE" "unknown option: $1 (run: $0 help)" ;;
		*) break ;;
		esac
	done

	local cmd=${1:-}
	if [ -z "$cmd" ]; then
		cmd_ship
		exit "$EX_OK"
	fi

	case $cmd in
	backend|frontend|both|--no-announce|-m|--message)
		cmd_ship "$@"
		exit "$EX_OK"
		;;
	esac
	shift

	case $cmd in
	menu)           interactive_menu ;;
	ship)           cmd_ship "$@" ;;
	install)        cmd_install "$@" ;;
	harden)         cmd_harden "$@" ;;
	sync)           cmd_sync "$@" ;;
	deploy|update)  cmd_deploy "$@" ;;
	announce)       cmd_announce "$@" ;;
	versions)       cmd_versions "$@" ;;
	rollback)       cmd_rollback "$@" ;;
	service)        cmd_service "$@" ;;
	config)         cmd_config "$@" ;;
	logs)           cmd_logs "$@" ;;
	health|doctor)  cmd_health "$@" ;;
	backup)         cmd_backup "$@" ;;
	release)        cmd_release "$@" ;;
	uninstall)      cmd_uninstall "$@" ;;
	help|-h|--help) usage ;;
	*)              die "$EX_USAGE" "unknown command '$cmd' (run: $0 help)" ;;
	esac
}

main "$@"
