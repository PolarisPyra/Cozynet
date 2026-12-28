#!/usr/bin/env bash
# Diana streamlined fresh server setup.
#
# Runs the full fresh Ubuntu/Debian VPS bootstrap in the right order:
#   1. Install Diana game server, PostgreSQL, certs, firewall, backups, and optional web UI
#   2. Harden OS & SSH (non-root sudo user, key-only SSH, unattended-upgrades, ufw, Tailscale)
#   3. Optionally configure Let's Encrypt HTTPS for the game title server
#   4. Verify live services, ports, and TLS with a full health check
#
# Usage:
#   ./setup.sh [options]
#
# Options:
#   --host <ip|alias|user@ip>   Target VPS over SSH (or VPS_HOST env var)
#   --user <user>               SSH login user for the VPS (or VPS_USER env var)
#   --password <password>       SSH and sudo password for the VPS (or VPS_PASSWORD env var)
#   --port <port>               SSH port for the VPS (or VPS_PORT env var)
#   --local                     Run directly on this machine (auto-detected on Ubuntu/Debian)
#   --skip-harden               Skip OS & SSH hardening
#   --skip-https                Skip optional HTTPS title server setup
#   -y, --yes                   Non-interactive mode (reads PUBLIC_IP, DOMAIN, WEBSITE, etc.)
#   -h, --help                  Show this help
set -euo pipefail

SCRIPT_PATH=$(readlink -f "$0")
REPO_DIR=$(cd "$(dirname "$SCRIPT_PATH")" && pwd)
DEPLOY="$REPO_DIR/deploy.sh"

TARGET_HOST=${VPS_HOST:-}
TARGET_USER=${VPS_USER:-}
TARGET_PASS=${VPS_PASSWORD:-}
TARGET_PORT=${VPS_PORT:-}
FORCE_LOCAL=0
SKIP_HARDEN=0
SKIP_HTTPS=0
ASSUME_YES=${ASSUME_YES:-0}

readonly SETUP_ENV_VARS=(
	PUBLIC_IP SERVER_NAME DB_PASSWORD AIMEDB_KEY GAMES REGISTERED_ONLY CERT_DIR IDAC_DATA
	ADD_CABINET ARCADE_NAME KEYCHIP COUNTRY WEBSITE DOMAIN CLOUDFLARE TLS_CERT TLS_KEY
	TURNSTILE_SITE_KEY TURNSTILE_SECRET_KEY CDN_URL FIREWALL ADMIN_USER SSH_PORT SSH_PUBKEY
	ENABLE_UPGRADES ENABLE_TAILSCALE LOCK_ROOT CLOSE_PUBLIC_SSH PUBLIC_HTTPS_TITLE
	TITLE_DOMAIN MATCHING_DOMAIN CERTBOT_EMAIL CHALLENGE CF_TOKEN
)

usage() {
	awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$SCRIPT_PATH"
}

die()  { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }
step() { printf '\n\033[1;36m==>\033[0m \033[1m%s\033[0m\n' "$*"; }
ok()   { printf '\033[1;32m[ok]\033[0m %s\n' "$*"; }
note() { printf '    %s\n' "$*"; }

is_debian_like() {
	[ -f /etc/os-release ] || return 1
	local os_id os_like
	os_id=$(awk -F= '$1=="ID"{gsub(/"/,"",$2); print $2}' /etc/os-release)
	os_like=$(awk -F= '$1=="ID_LIKE"{gsub(/"/,"",$2); print $2}' /etc/os-release)
	case " ${os_id:-} ${os_like:-} " in *" debian "* | *" ubuntu "*) return 0 ;; esac
	return 1
}

ask_yes() {
	local prompt=$1 default=${2:-no} hint="[y/N]" ans=""
	[ "$default" = yes ] && hint="[Y/n]"
	read -er -p "$prompt $hint: " ans
	ans=${ans,,}
	ans=${ans#"${ans%%[![:space:]]*}"}
	ans=${ans%"${ans##*[![:space:]]}"}
	[ -n "$ans" ] || ans=$default
	[[ $ans == y || $ans == yes ]]
}

require_val() {
	[ $# -ge 2 ] && [ -n "$2" ] || die "$1 requires a value"
}

while [ $# -gt 0 ]; do
	case $1 in
	--host)        require_val "$1" "${2:-}"; TARGET_HOST=$2; shift 2 ;;
	--host=*)      TARGET_HOST=${1#*=}; [ -n "$TARGET_HOST" ] || die "--host requires a value"; shift ;;
	--user)        require_val "$1" "${2:-}"; TARGET_USER=$2; shift 2 ;;
	--user=*)      TARGET_USER=${1#*=}; [ -n "$TARGET_USER" ] || die "--user requires a value"; shift ;;
	--password)    require_val "$1" "${2:-}"; TARGET_PASS=$2; shift 2 ;;
	--password=*)  TARGET_PASS=${1#*=}; [ -n "$TARGET_PASS" ] || die "--password requires a value"; shift ;;
	--port)        require_val "$1" "${2:-}"; TARGET_PORT=$2; shift 2 ;;
	--port=*)      TARGET_PORT=${1#*=}; [ -n "$TARGET_PORT" ] || die "--port requires a value"; shift ;;
	--local)       FORCE_LOCAL=1; shift ;;
	--skip-harden) SKIP_HARDEN=1; shift ;;
	--skip-https)  SKIP_HTTPS=1; shift ;;
	-y|--yes)      ASSUME_YES=1; shift ;;
	-h|--help)     usage; exit 0 ;;
	*)             die "unknown option: $1 (run: ./setup.sh --help)" ;;
	esac
done

if [ -n "$TARGET_PORT" ]; then
	[[ $TARGET_PORT =~ ^[0-9]+$ ]] && [ "$TARGET_PORT" -ge 1 ] && [ "$TARGET_PORT" -le 65535 ] ||
		die "--port must be a number between 1 and 65535"
fi

[ -x "$DEPLOY" ] || die "missing executable deploy script at $DEPLOY"

# Remote bootstrap: upload repo snapshot once and run the full pipeline inside one SSH session.
if [ "$FORCE_LOCAL" = 0 ] && { [ -n "$TARGET_HOST" ] || [ -n "$TARGET_USER" ] || ! is_debian_like || [ ! -d /run/systemd/system ]; }; then
	if [ -z "$TARGET_HOST" ]; then
		[ -t 0 ] && [ -t 1 ] || die "pass --host <user@ip> to set up a remote VPS"
		read -er -p "Target VPS SSH host (e.g. root@203.0.113.10): " TARGET_HOST
		[ -n "$TARGET_HOST" ] || die "aborted (no target host)"
	fi

	ssh_target=$TARGET_HOST
	if [ -n "$TARGET_USER" ]; then
		ssh_target="${TARGET_USER}@${TARGET_HOST#*@}"
	fi

	local_tmp=$(mktemp -d /tmp/diana-setup-local.XXXXXX)
	chmod 700 "$local_tmp"
	ctl_sock="$local_tmp/ssh.sock"
	rtmp=""

	cleanup_remote() {
		if [ -n "$rtmp" ] && [ -S "$ctl_sock" ]; then
			ssh -o BatchMode=yes -o ControlPath="$ctl_sock" "$ssh_target" \
				"rm -rf -- $(printf %q "$rtmp")" >/dev/null 2>&1 || true
		fi
		if [ -S "$ctl_sock" ]; then
			ssh -O exit -o ControlPath="$ctl_sock" "$ssh_target" >/dev/null 2>&1 || true
		fi
		rm -rf -- "$local_tmp"
	}
	trap cleanup_remote EXIT

	ssh_opts=(
		-o StrictHostKeyChecking=accept-new
		-o ControlMaster=auto
		-o "ControlPath=$ctl_sock"
		-o ControlPersist=30m
	)
	[ -n "$TARGET_PORT" ] && ssh_opts+=(-p "$TARGET_PORT")

	askpass=""
	if [ -n "$TARGET_PASS" ]; then
		ssh_opts+=(-o NumberOfPasswordPrompts=1)
		askpass="$local_tmp/askpass.sh"
		cat >"$askpass" <<'EOF'
#!/usr/bin/env sh
printf '%s\n' "$DIANA_SSH_PASS"
EOF
		chmod 700 "$askpass"
	fi

	run_ssh() {
		if [ -n "$askpass" ]; then
			DIANA_SSH_PASS="$TARGET_PASS" \
				SSH_ASKPASS="$askpass" \
				SSH_ASKPASS_REQUIRE=force \
				DISPLAY=none \
				ssh "${ssh_opts[@]}" "$@"
		else
			ssh "${ssh_opts[@]}" "$@"
		fi
	}

	step "Uploading repository snapshot to $ssh_target"
	rtmp=$(run_ssh "$ssh_target" 'mktemp -d /tmp/diana-setup.XXXXXX')
	[[ $rtmp =~ ^/tmp/diana-setup\.[A-Za-z0-9]+$ ]] || die "unexpected remote temp dir: $rtmp"

	tar -C "$REPO_DIR" --exclude=.git --exclude=node_modules --exclude='.env*' \
		--exclude=./backend/bin --exclude=./backend/logs --exclude=./backend/cert \
		--exclude=./frontend/dist --exclude=./frontend/build -czf - . |
		run_ssh "$ssh_target" "tar -xzf - -C $(printf %q "$rtmp")"

	# Pass sudo password over encrypted stdin (mode 0600) so it never appears in remote argv.
	if [ -n "$TARGET_PASS" ]; then
		printf '%s' "$TARGET_PASS" |
			run_ssh "$ssh_target" "umask 077 && cat > $(printf %q "$rtmp/.sudo-pass")"
	fi

	remote_flags=(--local)
	[ "$SKIP_HARDEN" = 1 ] && remote_flags+=(--skip-harden)
	[ "$SKIP_HTTPS" = 1 ] && remote_flags+=(--skip-https)
	[ "$ASSUME_YES" = 1 ] && remote_flags+=(--yes)

	# Forward non-empty setup env vars so unattended remote runs work too.
	env_prefix=""
	for var in "${SETUP_ENV_VARS[@]}"; do
		if [ -n "${!var:-}" ]; then
			env_prefix+="$var=$(printf %q "${!var}") "
		fi
	done

	run_ssh -t "$ssh_target" \
		"rtmp=$(printf %q "$rtmp"); trap 'rm -rf -- \"\$rtmp\"' EXIT; cd \"\$rtmp\" && ${env_prefix}./setup.sh ${remote_flags[*]}"
	rtmp=""
	exit 0
fi

# Local VPS execution: clean up any staged sudo secret and escalate to root once.
sudo_pass=$TARGET_PASS
if [ -f "$REPO_DIR/.sudo-pass" ]; then
	if [ -z "$sudo_pass" ]; then
		sudo_pass=$(cat "$REPO_DIR/.sudo-pass")
	fi
	rm -f -- "$REPO_DIR/.sudo-pass"
fi

unset VPS_PASSWORD TARGET_PASS DIANA_SSH_PASS DIANA_SUDO_PASS SUDO_ASKPASS

is_debian_like || die "setup requires Ubuntu or Debian (or pass --host <user@ip> from your PC)"
[ -d /run/systemd/system ] || die "setup requires systemd (not a container)"

if [ "$(id -u)" -ne 0 ]; then
	command -v sudo >/dev/null 2>&1 || die "run as root or install sudo"
	reexec_flags=(--local)
	[ "$SKIP_HARDEN" = 1 ] && reexec_flags+=(--skip-harden)
	[ "$SKIP_HTTPS" = 1 ] && reexec_flags+=(--skip-https)
	[ "$ASSUME_YES" = 1 ] && reexec_flags+=(--yes)

	sudo_env=()
	for var in "${SETUP_ENV_VARS[@]}"; do
		[ -n "${!var:-}" ] && sudo_env+=("$var=${!var}")
	done

	cmd=("$SCRIPT_PATH" "${reexec_flags[@]}")
	[ "${#sudo_env[@]}" -gt 0 ] && cmd=(env "${sudo_env[@]}" "${cmd[@]}")

	if [ -n "$sudo_pass" ] && ! sudo -n true 2>/dev/null; then
		sudo_askpass=$(mktemp /tmp/diana-sudo-askpass.XXXXXX)
		chmod 700 "$sudo_askpass"
		cat >"$sudo_askpass" <<'EOF'
#!/usr/bin/env sh
printf '%s\n' "$DIANA_SUDO_PASS"
EOF
		trap 'rm -f -- "$sudo_askpass"' EXIT
		DIANA_SUDO_PASS="$sudo_pass" SUDO_ASKPASS="$sudo_askpass" sudo -A "${cmd[@]}"
		exit $?
	fi
	unset sudo_pass
	exec sudo "${cmd[@]}"
fi
unset sudo_pass

already_hardened=0
[ -f /etc/ssh/sshd_config.d/00-hardening.conf ] && already_hardened=1

plan=("install")
if [ "$SKIP_HARDEN" = 0 ] && [ "$already_hardened" = 0 ]; then
	plan+=("harden")
fi
if [ "$SKIP_HTTPS" = 0 ] && [ ! -f /etc/nginx/sites-enabled/diana-title.conf ]; then
	plan+=("optional HTTPS title server")
fi
plan+=("health check")

plan_str=${plan[0]}
for item in "${plan[@]:1}"; do
	plan_str+=" -> $item"
done
step "Setup plan: $plan_str"

yes_flag=()
[ "$ASSUME_YES" = 1 ] && yes_flag=(--yes)

# 1. Install Diana, PostgreSQL, certs, firewall, backups, and optional web UI.
"$DEPLOY" --local ${yes_flag[@]+"${yes_flag[@]}"} install --no-harden

# 2. Harden OS & SSH (if not already hardened or skipped).
if [ "$SKIP_HARDEN" = 0 ]; then
	if [ "$already_hardened" = 1 ]; then
		ok "OS & SSH hardening already configured (/etc/ssh/sshd_config.d/00-hardening.conf); skipping"
	elif [ "$ASSUME_YES" = 1 ] || ask_yes "Run OS & SSH hardening now (recommended on fresh VPS)" yes; then
		"$DEPLOY" --local ${yes_flag[@]+"${yes_flag[@]}"} harden
	else
		note "Skipped hardening (run later with: ./deploy.sh harden)"
	fi
fi

# 3. Optional Let's Encrypt HTTPS for the game title server (e.g. IDAC 3.x / modern titles).
if [ "$SKIP_HTTPS" = 0 ] && [ ! -f /etc/nginx/sites-enabled/diana-title.conf ]; then
	if [ -n "${TITLE_DOMAIN:-}" ]; then
		"$DEPLOY" --local ${yes_flag[@]+"${yes_flag[@]}"} config https
	elif [ "$ASSUME_YES" = 0 ] && [ -t 0 ] && [ -t 1 ] &&
		ask_yes "Configure Let's Encrypt HTTPS for the game title server (optional, requires a DNS-only subdomain)" no; then
		"$DEPLOY" --local config https
	fi
fi

# 4. Verify live services, ports, and TLS.
"$DEPLOY" --local health

step "Fresh server setup complete"
if [ -f /etc/ssh/sshd_config.d/00-hardening.conf ]; then
	admin_user=$(awk '$1 == "AllowUsers" { print $2; exit }' /etc/ssh/sshd_config.d/00-hardening.conf || true)
	ssh_port=$(awk '$1 == "Port" && $2 != 22 { print $2; exit }' /etc/ssh/sshd_config.d/00-hardening.conf || true)
	ssh_port=${ssh_port:-22}
	if [ -n "$admin_user" ]; then
		note "On your workstation, add this VPS to ~/.ssh/config as user '$admin_user' (port $ssh_port)."
	fi
fi
note "Ship future updates from your workstation with: ./deploy.sh"
