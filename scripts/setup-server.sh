#!/usr/bin/env bash
# Installs (or updates) the release/backup helpers, systemd units, and nginx
# configs on the server in one shot. Run it on your PC; it asks for your sudo
# password on the server once.
#
#   scripts/setup-server.sh     (or: make setup-server)
#   HOST=vps scripts/setup-server.sh
#
# It asks once for the server's ssh name and saves it in this clone
# (git config cozynet.host). DOMAIN=example.com changes the website's domain;
# without it the one already on the server stays.
#
# The CI deploy jobs only ever run two commands as root on the server:
#   /usr/local/sbin/diana-release     (backend/deploy/diana-release.sh)
#   /usr/local/sbin/cozynet-release   (frontend/deploy/cozynet-release.sh)
# CI checks that the installed copies match the repo and refuses to deploy if
# they don't, so run this again whenever a helper or server config changes.
set -euo pipefail

DOMAIN=${DOMAIN:-}
[ -t 0 ] && [ -t 1 ] || { echo "Run this from a terminal: it asks for passwords." >&2; exit 1; }
cd "$(dirname "$0")/.."
. scripts/lib.sh
server_host

helpers=(
	backend/deploy/diana-release.sh
	frontend/deploy/cozynet-release.sh
	backend/deploy/backup/diana-backup.sh
)
sudo_helpers=(diana-release cozynet-release)

extra_files=(
	backend/deploy/backup/diana-backup.service
	backend/deploy/systemd/diana.service
	frontend/deploy/systemd/cozynet.service
	frontend/deploy/nginx/cozynet-security-headers.conf
	frontend/deploy/nginx/cozynet.conf
	frontend/deploy/update-cloudflare-ips.sh
)

user=$(ssh "$HOST" id -un)
[[ $user =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo "Unexpected remote username: $user" >&2; exit 1; }

tmp=$(ssh "$HOST" 'mktemp -d /tmp/release-helpers.XXXXXX')
[[ $tmp =~ ^/tmp/release-helpers\.[A-Za-z0-9]+$ ]] || { echo "Unexpected remote temp dir: $tmp" >&2; exit 1; }
trap 'ssh "$HOST" "rm -rf -- $(printf %q "$tmp")" >/dev/null 2>&1 || true' EXIT

scp -q "${helpers[@]}" "${extra_files[@]}" "$HOST:$tmp/"

remote_script='
set -euo pipefail
tmp=$1
user=$2
domain=$3

# 1. Release, backup, and Cloudflare helper scripts
install -o root -g root -m 755 "$tmp/diana-release.sh" /usr/local/sbin/diana-release
install -o root -g root -m 755 "$tmp/cozynet-release.sh" /usr/local/sbin/cozynet-release
install -o root -g root -m 755 "$tmp/diana-backup.sh" /usr/local/sbin/diana-backup
install -o root -g root -m 755 "$tmp/update-cloudflare-ips.sh" /usr/local/sbin/update-cloudflare-ips.sh

# 2. Sudoers rule for CI deploy helpers only
printf "%s ALL=(root) NOPASSWD: /usr/local/sbin/diana-release, /usr/local/sbin/cozynet-release\n" "$user" > /etc/sudoers.d/release-helpers.new
chmod 440 /etc/sudoers.d/release-helpers.new
visudo -cqf /etc/sudoers.d/release-helpers.new
mv /etc/sudoers.d/release-helpers.new /etc/sudoers.d/release-helpers
rm -f /etc/sudoers.d/diana-release

# 3. Systemd units
install -o root -g root -m 644 "$tmp/diana-backup.service" /etc/systemd/system/diana-backup.service
install -o root -g root -m 644 "$tmp/diana.service" /etc/systemd/system/diana.service
install -o root -g root -m 644 "$tmp/cozynet.service" /etc/systemd/system/cozynet.service
systemctl daemon-reload

# 4. Nginx security headers + site config (preserves existing domain, rolls back if nginx -t fails)
if [ -d /etc/nginx ]; then
	install -d -o root -g root -m 755 /etc/nginx/snippets
	install -o root -g root -m 644 "$tmp/cozynet-security-headers.conf" /etc/nginx/snippets/cozynet-security-headers.conf

	if [ -f /etc/nginx/sites-available/cozynet.conf ]; then
		if [ -z "$domain" ]; then
			domain=$(awk "/^[[:space:]]*server_name[[:space:]]+/ { gsub(/;/, \"\", \$2); if (\$2 !~ /^www\\./) { print \$2; exit } }" /etc/nginx/sites-available/cozynet.conf || true)
		fi
		[ -n "$domain" ] || { echo "No server_name in /etc/nginx/sites-available/cozynet.conf; run again with DOMAIN=your.domain" >&2; exit 1; }
		[[ $domain =~ ^[A-Za-z0-9.-]+$ ]] || { echo "Unexpected nginx domain: $domain" >&2; exit 1; }

		bak=$(mktemp /tmp/cozynet.conf.bak.XXXXXX)
		cp -p /etc/nginx/sites-available/cozynet.conf "$bak"
		sed "s/example\.com/${domain}/g" "$tmp/cozynet.conf" > /etc/nginx/sites-available/cozynet.conf.new
		if [ -e /etc/nginx/sites-enabled/diana-title.conf ] && [ -f /etc/nginx/snippets/cloudflare-only.conf ]; then
			sed -i "s|^[[:space:]]*#[[:space:]]*include /etc/nginx/snippets/cloudflare-only\.conf;|    include /etc/nginx/snippets/cloudflare-only.conf;|" /etc/nginx/sites-available/cozynet.conf.new
		fi
		chown root:root /etc/nginx/sites-available/cozynet.conf.new
		chmod 644 /etc/nginx/sites-available/cozynet.conf.new
		mv /etc/nginx/sites-available/cozynet.conf.new /etc/nginx/sites-available/cozynet.conf

		if nginx -t; then
			rm -f "$bak"
			systemctl is-active --quiet nginx && systemctl reload nginx
		else
			mv "$bak" /etc/nginx/sites-available/cozynet.conf
			echo "nginx -t failed; restored previous /etc/nginx/sites-available/cozynet.conf" >&2
			exit 1
		fi
	fi
fi

# 5. Cozynet permissions hardening (keep dist/ readable by nginx without www-data in cozynet group)
if [ -d /opt/cozynet ]; then
	chmod 755 /opt/cozynet
	[ -d /opt/cozynet/releases ] && chmod 755 /opt/cozynet/releases
	if [ -L /opt/cozynet/current ]; then
		cur=$(readlink -f /opt/cozynet/current || true)
		if [ -n "$cur" ] && [ -d "$cur" ]; then
			chmod 755 "$cur"
			[ -d "$cur/dist" ] && chmod -R a+rX "$cur/dist"
		fi
	fi
fi
if id -nG www-data 2>/dev/null | grep -qw cozynet; then
	gpasswd -d www-data cozynet >/dev/null
	systemctl is-active --quiet nginx && systemctl reload nginx
fi

# 6. Check /etc/cozynet/cozynet.env permissions and required settings (without printing values)
if [ -f /etc/cozynet/cozynet.env ]; then
	chown root:root /etc/cozynet/cozynet.env
	chmod 600 /etc/cozynet/cozynet.env
	jwt_len=$({ grep -E "^[[:space:]]*JWT_SECRET=" /etc/cozynet/cozynet.env || true; } | head -n1 | cut -d= -f2- | tr -d "\"\047\r\n " | wc -c)
	if [ "${jwt_len:-0}" -lt 32 ]; then
		echo "WARNING: JWT_SECRET in /etc/cozynet/cozynet.env is missing or shorter than 32 chars (cozynet will refuse to start in prod)." >&2
	fi
	ts_site=$(grep -Ec "^[[:space:]]*TURNSTILE_SITE_KEY=.+" /etc/cozynet/cozynet.env || true)
	ts_sec=$(grep -Ec "^[[:space:]]*TURNSTILE_SECRET_KEY=.+" /etc/cozynet/cozynet.env || true)
	if [ "$ts_site" -ne "$ts_sec" ]; then
		echo "WARNING: Only one of TURNSTILE_SITE_KEY / TURNSTILE_SECRET_KEY is set in /etc/cozynet/cozynet.env." >&2
	fi
fi

rm -rf -- "$tmp"
'

echo "Updating release helpers, systemd units, and nginx configs on $HOST (sudo asks for your password)"
ssh -t "$HOST" "sudo bash -c $(printf %q "$remote_script") _ $(printf %q "$tmp") $(printf %q "$user") $(printf %q "$DOMAIN")"

echo "Checking"
for h in "${helpers[@]}"; do
	name=$(basename "$h" .sh)
	want=$(sha256sum "$h" | cut -d' ' -f1)
	have=$(ssh "$HOST" "sha256sum /usr/local/sbin/$name" | cut -d' ' -f1)
	[ "$want" = "$have" ] || { echo "$name on $HOST doesn't match $h" >&2; exit 1; }
done
for name in "${sudo_helpers[@]}"; do
	ssh "$HOST" "sudo -n /usr/local/sbin/$name status" | sed "s/^/  $name: /"
done
echo "Done. Server is ready for git push origin main."
