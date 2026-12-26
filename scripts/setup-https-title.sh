#!/usr/bin/env bash
# One-shot setup for Diana HTTPS title servers on your VPS (Nginx 443 + Let's Encrypt).
#
# Run from your PC (asks for your VPS sudo password once):
#   scripts/setup-https-title.sh
#   make setup-https-title
#
# Optional env overrides (skips prompts when set):
#   HOST=vps
#   TITLE_DOMAIN=title.example.com
#   MATCHING_DOMAIN=matching.example.com   # optional; leave empty to share TITLE_DOMAIN
#   CERTBOT_EMAIL=you@example.com
#   CHALLENGE=http                         # "http" (standalone, default) or "cloudflare" (DNS-01)
#
# What this does on the VPS:
#   1. Checks that your DNS-only (unproxied) A record resolves to the VPS IP
#   2. Installs Certbot if needed and issues a Let's Encrypt certificate
#   3. Installs /usr/local/sbin/update-cloudflare-ips.sh and generates the
#      Cloudflare real_ip + geo $realip_remote_addr allowlist snippet
#   4. Installs /etc/nginx/sites-available/diana-title.conf and enables it
#   5. Enables Cloudflare-only IP enforcement in /etc/nginx/sites-available/cozynet.conf
#   6. Opens ufw 443/tcp for direct cabinet HTTPS traffic (while nginx keeps
#      Cozynet restricted to Cloudflare IPs)
#   7. Updates /opt/diana/config/core.yaml (and idac.yaml if MATCHING_DOMAIN is set)
#      while keeping comments and existing secrets intact, then restarts Diana
#   8. Verifies HTTPS end-to-end against your new title domain(s)
set -euo pipefail

[ -t 0 ] && [ -t 1 ] || { echo "Run this from a terminal: it prompts for domain details and sudo." >&2; exit 1; }
stty icrnl icanon echo 2>/dev/null || true
cd "$(dirname "$0")/.."
. scripts/lib.sh
server_host

is_domain_only() {
	local h=${1,,}
	is_domain "$h" >/dev/null 2>&1
}

trim_input() {
	local v=${1%$'\r'}
	v=${v#"${v%%[![:space:]]*}"}
	v=${v%"${v##*[![:space:]]}"}
	printf '%s' "$v"
}

TITLE_DOMAIN=${TITLE_DOMAIN:-}
MATCHING_DOMAIN=${MATCHING_DOMAIN:-}
CERTBOT_EMAIL=${CERTBOT_EMAIL:-}
CHALLENGE=${CHALLENGE:-}

echo
echo "=== Diana HTTPS Title Server Setup ($HOST) ==="
echo "Before continuing, make sure you created a DNS-only (grey cloud / unproxied)"
echo "A record pointing your title domain directly at your VPS IP."
echo

while [ -z "$TITLE_DOMAIN" ] || ! is_domain_only "$TITLE_DOMAIN"; do
	[ -n "$TITLE_DOMAIN" ] && echo "  Must be a real domain name (not an IP address), e.g. title.example.com."
	read -er -p "Title domain (e.g. title.yourdomain.tld): " TITLE_DOMAIN
	TITLE_DOMAIN=$(trim_input "${TITLE_DOMAIN,,}")
done

if [ -z "${MATCHING_DOMAIN+x}" ] || [ -z "$MATCHING_DOMAIN" ]; then
	read -er -p "Optional separate IDAC matching domain (Enter to share $TITLE_DOMAIN): " MATCHING_DOMAIN
	MATCHING_DOMAIN=$(trim_input "${MATCHING_DOMAIN,,}")
fi
while [ -n "$MATCHING_DOMAIN" ] && ! is_domain_only "$MATCHING_DOMAIN"; do
	echo "  Must be a real domain name (or blank to skip)."
	read -er -p "Optional separate IDAC matching domain (Enter to skip): " MATCHING_DOMAIN
	MATCHING_DOMAIN=$(trim_input "${MATCHING_DOMAIN,,}")
done
if [ "$MATCHING_DOMAIN" = "$TITLE_DOMAIN" ]; then
	MATCHING_DOMAIN=""
fi

while [ -z "$CERTBOT_EMAIL" ] || [[ ! $CERTBOT_EMAIL =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; do
	[ -n "$CERTBOT_EMAIL" ] && echo "  Enter a valid email address for Let's Encrypt expiry notices."
	read -er -p "Email for Let's Encrypt: " CERTBOT_EMAIL
	CERTBOT_EMAIL=$(trim_input "$CERTBOT_EMAIL")
done

if [ -z "$CHALLENGE" ]; then
	echo
	echo "Certificate challenge method:"
	echo "  1) HTTP-01 standalone (recommended: ~5s Diana restart, no API token needed)"
	echo "  2) Cloudflare DNS-01 (zero downtime, requires Cloudflare DNS-Edit API token)"
	read -er -p "Choose [1/2] (default 1): " choice
	choice=$(trim_input "$choice")
	case "${choice:-1}" in
		1|http)       CHALLENGE=http ;;
		2|cloudflare) CHALLENGE=cloudflare ;;
		*)            echo "Invalid choice: $choice" >&2; exit 1 ;;
	esac
fi
[[ $CHALLENGE == http || $CHALLENGE == cloudflare ]] || { echo "CHALLENGE must be http or cloudflare" >&2; exit 1; }

CF_TOKEN=""
if [ "$CHALLENGE" = "cloudflare" ]; then
	read -r -s -p "Cloudflare API token (Zone:DNS:Edit): " CF_TOKEN
	echo
	CF_TOKEN=$(trim_input "$CF_TOKEN")
	[ -n "$CF_TOKEN" ] || { echo "Cloudflare API token cannot be empty." >&2; exit 1; }
fi

echo
echo "Summary:"
echo "  VPS host:        $HOST"
echo "  Title domain:    $TITLE_DOMAIN"
if [ -n "$MATCHING_DOMAIN" ]; then
	echo "  Matching domain: $MATCHING_DOMAIN"
else
	echo "  Matching domain: (shared with $TITLE_DOMAIN)"
fi
echo "  Certbot email:   $CERTBOT_EMAIL"
echo "  Challenge:       $CHALLENGE"
echo
read -er -p "Proceed? [y/N] " confirm
confirm=$(trim_input "$confirm")
[[ ${confirm,,} == y || ${confirm,,} == yes ]] || { echo "Aborted."; exit 0; }

tmp=$(ssh "$HOST" 'mktemp -d /tmp/diana-https-setup.XXXXXX')
[[ $tmp =~ ^/tmp/diana-https-setup\.[A-Za-z0-9]+$ ]] || { echo "Unexpected remote temp dir: $tmp" >&2; exit 1; }
trap 'ssh "$HOST" "rm -rf -- $(printf %q "$tmp")" >/dev/null 2>&1 || true' EXIT

scp -q backend/deploy/nginx/diana-title.conf frontend/deploy/update-cloudflare-ips.sh "$HOST:$tmp/"
if [ -n "$CF_TOKEN" ]; then
	# Send the token over stdin into a 0600 file so it never appears in argv/ps.
	printf 'dns_cloudflare_api_token = %s\n' "$CF_TOKEN" | ssh "$HOST" "umask 077 && cat > $(printf %q "$tmp/cloudflare.ini")"
fi

read -r -d '' remote_script <<'REMOTE' || true
set -euo pipefail

tmp=$1
title_domain=$2
matching_domain=$3
email=$4
challenge=$5

domains=("$title_domain")
[ -n "$matching_domain" ] && domains+=("$matching_domain")

# 1. Pre-flight DNS check
vps_ip=$(curl -4fsS --max-time 10 https://api.ipify.org 2>/dev/null || curl -4fsS --max-time 10 https://ifconfig.me 2>/dev/null || true)
if [ -n "$vps_ip" ]; then
	for d in "${domains[@]}"; do
		resolved=$(getent ahostsv4 "$d" 2>/dev/null | awk '{print $1}' | sort -u | tr '\n' ' ' | sed 's/ $//')
		if [ "$resolved" != "$vps_ip" ]; then
			echo "WARNING: $d resolves to '${resolved:-<none>}', expected VPS IP '$vps_ip'." >&2
			echo "  Make sure the A record exists and is DNS-only (grey cloud, NOT Cloudflare proxied)." >&2
			read -r -p "Continue anyway? [y/N] " ans
			[[ ${ans,,} == y || ${ans,,} == yes ]] || exit 1
		fi
	done
fi

# 2. Install certbot (and Cloudflare DNS plugin if requested)
need_pkgs=()
command -v certbot >/dev/null 2>&1 || need_pkgs+=(certbot)
if [ "$challenge" = "cloudflare" ]; then
	dpkg -s python3-certbot-dns-cloudflare >/dev/null 2>&1 || need_pkgs+=(python3-certbot-dns-cloudflare)
fi
if [ ${#need_pkgs[@]} -gt 0 ]; then
	echo "Installing packages: ${need_pkgs[*]}"
	DEBIAN_FRONTEND=noninteractive apt-get update -qq
	DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "${need_pkgs[@]}"
fi

# 3. Install updated Cloudflare helper and generate snippets/cloudflare-only.conf first
install -o root -g root -m 755 "$tmp/update-cloudflare-ips.sh" /usr/local/sbin/update-cloudflare-ips.sh
/usr/local/sbin/update-cloudflare-ips.sh

# 4. Issue (or expand) Let's Encrypt certificate
cert_dir="/etc/letsencrypt/live/$title_domain"
cert_args=(certonly --non-interactive --agree-tos --email "$email" --cert-name "$title_domain" --expand)
for d in "${domains[@]}"; do
	cert_args+=(-d "$d")
done

if [ "$challenge" = "cloudflare" ]; then
	install -d -o root -g root -m 700 /etc/letsencrypt
	install -o root -g root -m 600 "$tmp/cloudflare.ini" /etc/letsencrypt/cloudflare.ini
	rm -f "$tmp/cloudflare.ini"
	certbot "${cert_args[@]}" \
		--dns-cloudflare \
		--dns-cloudflare-credentials /etc/letsencrypt/cloudflare.ini \
		--deploy-hook "systemctl reload nginx"
else
	# Guarantee Diana starts back up even if certbot fails.
	diana_was_active=0
	systemctl is-active --quiet diana && diana_was_active=1
	restart_diana_on_err() {
		if [ "$diana_was_active" = 1 ] && ! systemctl is-active --quiet diana; then
			systemctl start diana || true
		fi
	}
	trap restart_diana_on_err ERR
	certbot "${cert_args[@]}" \
		--standalone \
		--pre-hook "systemctl stop diana" \
		--post-hook "systemctl start diana" \
		--deploy-hook "systemctl reload nginx"
	trap - ERR
fi

[ -f "$cert_dir/fullchain.pem" ] && [ -f "$cert_dir/privkey.pem" ] || {
	echo "Certificate files missing in $cert_dir" >&2
	exit 1
}

# 5. Install and enable diana-title.conf, and enable cloudflare-only.conf in cozynet.conf
server_names="$title_domain"
[ -n "$matching_domain" ] && server_names="$title_domain $matching_domain"

diana_conf=/etc/nginx/sites-available/diana-title.conf
diana_link=/etc/nginx/sites-enabled/diana-title.conf
cozynet_conf=/etc/nginx/sites-available/cozynet.conf

diana_bak=""
cozynet_bak=""
diana_link_existed=0
[ -f "$diana_conf" ] && { diana_bak=$(mktemp /tmp/diana-title.conf.bak.XXXXXX); cp -p "$diana_conf" "$diana_bak"; }
[ -L "$diana_link" ] && diana_link_existed=1
[ -f "$cozynet_conf" ] && { cozynet_bak=$(mktemp /tmp/cozynet.conf.bak.XXXXXX); cp -p "$cozynet_conf" "$cozynet_bak"; }

rollback_nginx() {
	if [ -n "$diana_bak" ] && [ -f "$diana_bak" ]; then
		mv -f "$diana_bak" "$diana_conf"
	else
		rm -f "$diana_conf"
	fi
	if [ "$diana_link_existed" = 0 ]; then
		rm -f "$diana_link"
	fi
	if [ -n "$cozynet_bak" ] && [ -f "$cozynet_bak" ]; then
		mv -f "$cozynet_bak" "$cozynet_conf"
	fi
}

sed \
	-e "s|server_name title\.example\.com;|server_name ${server_names};|" \
	-e "s|title\.example\.com|${title_domain}|g" \
	"$tmp/diana-title.conf" > "${diana_conf}.new"
chown root:root "${diana_conf}.new"
chmod 644 "${diana_conf}.new"
mv -f "${diana_conf}.new" "$diana_conf"
ln -sfn "$diana_conf" "$diana_link"

if [ -f "$cozynet_conf" ]; then
	python3 - "$cozynet_conf" <<'PY'
import re, sys, os

path = sys.argv[1]
with open(path, "r", encoding="utf-8") as f:
    text = f.read()

include_line = "include /etc/nginx/snippets/cloudflare-only.conf;"

# Uncomment existing commented include lines first.
text = re.sub(
    r"^([ \t]*)#[ \t]*include[ \t]+/etc/nginx/snippets/cloudflare-only\.conf;[ \t]*$",
    r"\1" + include_line,
    text,
    flags=re.MULTILINE,
)

# Ensure every top-level server { ... } block contains the active include line.
lines = text.splitlines(keepends=True)
out = []
i = 0
while i < len(lines):
    line = lines[i]
    if re.match(r"^[ \t]*server[ \t]*\{[ \t]*$", line):
        # Collect block to matching brace depth 0.
        block = [line]
        depth = line.count("{") - line.count("}")
        i += 1
        while i < len(lines) and depth > 0:
            depth += lines[i].count("{") - lines[i].count("}")
            block.append(lines[i])
            i += 1
        has_include = any(
            re.match(r"^[ \t]*include[ \t]+/etc/nginx/snippets/cloudflare-only\.conf;", b)
            for b in block
        )
        if not has_include:
            block.insert(1, "    " + include_line + "\n")
        out.extend(block)
    else:
        out.append(line)
        i += 1

tmp_path = path + ".new"
with open(tmp_path, "w", encoding="utf-8") as f:
    f.writelines(out)
os.replace(tmp_path, path)
PY
	chown root:root "$cozynet_conf"
	chmod 644 "$cozynet_conf"
fi

if ! nginx -t; then
	echo "nginx -t failed; rolling back nginx changes" >&2
	rollback_nginx
	exit 1
fi
rm -f "${diana_bak:-}" "${cozynet_bak:-}"
systemctl reload nginx

# 6. Refresh Cloudflare nginx + ufw rules (now sees diana-title.conf enabled -> opens 443 publicly)
/usr/local/sbin/update-cloudflare-ips.sh

# 7. Update /opt/diana/config/core.yaml (and idac.yaml if matching_domain set) preserving comments
stamp=$(date -u +%Y%m%d-%H%M%S)
core_yaml=/opt/diana/config/core.yaml
idac_yaml=/opt/diana/config/idac.yaml

[ -f "$core_yaml" ] || { echo "Missing $core_yaml" >&2; exit 1; }
cp -p "$core_yaml" "${core_yaml}.bak.${stamp}"
chmod 640 "${core_yaml}.bak.${stamp}"

python3 - "$core_yaml" "$title_domain" "$idac_yaml" "$matching_domain" <<'PY'
import os, re, sys

def update_yaml_section(path, section, updates):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            lines = f.readlines()
    else:
        lines = []

    sec_re = re.compile(rf"^{re.escape(section)}:[ \t]*(?:#.*)?\r?\n?$")
    top_re = re.compile(r"^[A-Za-z0-9_.-]+:[ \t]*")

    sec_start = None
    for idx, line in enumerate(lines):
        if sec_re.match(line):
            sec_start = idx
            break

    if sec_start is None:
        if lines and not lines[-1].endswith("\n"):
            lines[-1] += "\n"
        if lines and lines[-1].strip() != "":
            lines.append("\n")
        lines.append(f"{section}:\n")
        for k, v in updates.items():
            lines.append(f"  {k}: {v}\n")
    else:
        sec_end = len(lines)
        indent = "  "
        for idx in range(sec_start + 1, len(lines)):
            line = lines[idx]
            if top_re.match(line):
                sec_end = idx
                break
            m = re.match(r"^([ \t]+)[A-Za-z0-9_.-]+:", line)
            if m and indent == "  ":
                indent = m.group(1)

        seen = set()
        new_sec = []
        for idx in range(sec_start + 1, sec_end):
            line = lines[idx]
            m = re.match(r"^([ \t]+)([A-Za-z0-9_.-]+):(.*)$", line.rstrip("\r\n"))
            if m and m.group(2) in updates:
                k = m.group(2)
                if k not in seen:
                    new_sec.append(f"{m.group(1)}{k}: {updates[k]}\n")
                    seen.add(k)
                continue
            new_sec.append(line)

        missing = [f"{indent}{k}: {v}\n" for k, v in updates.items() if k not in seen]
        if missing:
            # Insert right after the last non-blank line of the section.
            insert_at = len(new_sec)
            while insert_at > 0 and new_sec[insert_at - 1].strip() == "":
                insert_at -= 1
            new_sec[insert_at:insert_at] = missing

        lines[sec_start + 1:sec_end] = new_sec

    tmp_path = path + ".new"
    with open(tmp_path, "w", encoding="utf-8") as f:
        f.writelines(lines)
    os.replace(tmp_path, path)

core_yaml, title_domain, idac_yaml, matching_domain = sys.argv[1:5]
update_yaml_section(core_yaml, "server", {
    "hostname": f'"{title_domain}"',
    "title_hostname": f'"{title_domain}"',
    "use_https": "True",
    "is_using_proxy": "True",
    "proxy_port": "80",
    "proxy_port_ssl": "443",
})

if matching_domain:
    update_yaml_section(idac_yaml, "server", {
        "matching_domain": f'"{matching_domain}"',
    })
PY

chown root:diana "$core_yaml"
chmod 640 "$core_yaml"
if [ -n "$matching_domain" ] && [ -f "$idac_yaml" ]; then
	chown root:diana "$idac_yaml"
	chmod 640 "$idac_yaml"
fi

# 8. Restart Diana and verify
systemctl restart diana
for _ in $(seq 1 20); do
	if curl -fsS http://127.0.0.1/ >/dev/null 2>&1; then
		break
	fi
	sleep 0.5
done

echo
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

echo
echo "Running HTTPS title server setup on $HOST (sudo asks for your password once)..."
ssh -t "$HOST" "sudo bash -c $(printf %q "$remote_script") _ $(printf %q "$tmp") $(printf %q "$TITLE_DOMAIN") $(printf %q "$MATCHING_DOMAIN") $(printf %q "$CERTBOT_EMAIL") $(printf %q "$CHALLENGE")"

echo
echo "Done! Next, point each cabinet's segatools.ini ([dns] default=) at $TITLE_DOMAIN"
echo "(you can run: scripts/setup-game.sh)."
