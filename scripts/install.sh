#!/usr/bin/env bash
# Installs Diana (the game server) on this server, and Cozynet (the website) if
# you want it. Run it on a fresh Ubuntu server, from a clone of the repo:
#
#   sudo scripts/install.sh
#
# It asks everything first, shows a summary, and then runs on its own for a few
# minutes. Press Enter to take the answer in [brackets]. Run it again to update
# (git pull && sudo scripts/install.sh --yes): it keeps your config, certificates
# and data. If it stops halfway, fix the cause and run it again.
#
# Without questions: --yes takes every default, and any answer can be given as a
# variable, for example
#   sudo PUBLIC_IP=203.0.113.10 DOMAIN=example.com WEBSITE=yes scripts/install.sh --yes
#
#   PUBLIC_IP        address the games connect to
#   SERVER_NAME      name of the network
#   DB_PASSWORD      database password             (empty: a random one)
#   AIMEDB_KEY       16 character Aime key         (empty: card service off)
#   CERT_DIR         folder with server.pem, server.key and billing.key
#                    (empty: makes a new set)
#   GAMES            "chuni ongeki mai2 cardmaker popn idac", or all
#   IDAC_DATA        Initial D game folder or time release JSON (optional)
#   REGISTERED_ONLY  yes: only cabinets you added can connect
#   ADD_CABINET      yes: add the first cabinet now, with ARCADE_NAME, KEYCHIP
#                    (empty: makes one) and COUNTRY
#   WEBSITE          yes: also install Cozynet, with DOMAIN, CLOUDFLARE (yes/no),
#                    TLS_CERT, TLS_KEY (empty: self-signed), TURNSTILE_SITE_KEY,
#                    TURNSTILE_SECRET_KEY and CDN_URL
#   FIREWALL         yes: set up ufw
set -euo pipefail

repo=$(cd "$(dirname "$0")/.." && pwd)
. "$repo/scripts/lib.sh"

case ${1:-} in
"") ;;
-y | --yes) ASSUME_YES=1 ;;
*) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; [[ $1 == -h || $1 == --help ]]; exit ;;
esac

etc=/opt/diana/config
certs=/opt/diana/cert
webenv=/etc/cozynet/cozynet.env
site=/etc/nginx/sites-available/cozynet.conf
cache=/var/cache/cozynet-setup
swap=$cache/swapfile
all_games="chuni ongeki mai2 cardmaker popn idac"
tmp=
installing=
cleanup() {
	local rc=$?
	[ $rc = 0 ] || [ -z "$installing" ] || printf '\nIt stopped before the end. Fix the cause above and run this again.\n' >&2
	[ -z "$tmp" ] || rm -rf -- "$tmp"
	if [ -f "$swap" ]; then swapoff "$swap" 2>/dev/null || true; rm -f "$swap"; fi
}
trap cleanup EXIT

# --- checks ---------------------------------------------------------------

[ "$(id -u)" = 0 ] || die "run it with sudo: sudo scripts/install.sh"
need_terminal
[ -f /etc/os-release ] && . /etc/os-release
case " ${ID:-} ${ID_LIKE:-} " in *" debian "* | *" ubuntu "*) ;; *) die "this needs Ubuntu or Debian" ;; esac
[ -d /run/systemd/system ] || die "this needs a real server with systemd, not a container"
[ "${ID:-}-${VERSION_ID:-}" = ubuntu-26.04 ] || warn "tested on Ubuntu 26.04 only; this is ${PRETTY_NAME:-unknown}"
case $(uname -m) in
x86_64) goarch=amd64 ;;
aarch64) goarch=arm64 ;;
*) die "no build for $(uname -m)" ;;
esac
[ "$(df --output=avail -k /var | tail -n1)" -ge 4000000 ] || die "less than 4 GB free on /var"

# Diana needs port 80 itself.
holder=$(ss -Hltnp 'sport = :80' | grep -o 'users:(("[^"]*' | cut -d'"' -f2 | sort -u | tr '\n' ' ' || true)
[[ -z $holder || $holder == "diana " ]] || die "port 80 is used by $holder- games need it. Stop and disable that first"

# --- questions ------------------------------------------------------------

is_aimedb_key() { [ -z "$1" ] || [ "${#1}" = 16 ] && is_plain_or_empty "$1" || { echo "the key has 16 characters"; return 1; }; }
is_cert_dir() {
	local f
	[ -n "$1" ] || return 0
	for f in server.pem server.key billing.key; do [ -s "$1/$f" ] || { echo "no $f in $1"; return 1; }; done
}
is_games() {
	local g
	[ "$1" != all ] || return 0
	[ -n "$1" ] || { echo "name at least one"; return 1; }
	for g in $1; do [[ " $all_games " == *" $g "* ]] || { echo "unknown game: $g"; return 1; }; done
}
has_game() { [[ " $GAMES " == *" $1 "* ]]; }

new_config=no new_install=no
[ -f $etc/core.yaml ] || new_config=yes
[ -e /opt/diana/bin/diana ] || new_install=yes

if [ $new_config = yes ]; then
	step "Game server"
	guess=$(ip -4 route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n1)
	if [[ $guess =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.) ]]; then
		note "$guess is a private address. Use the public one if cabinets connect over the internet."
	fi
	ask PUBLIC_IP "Address the games connect to" "$guess" is_server_ip
	ask SERVER_NAME "Name of your network" Diana is_label
	ask_secret DB_PASSWORD "Database password (Enter makes a random one)" "" is_password_or_empty
	ask_secret AIMEDB_KEY "Aime key, 16 characters (Enter: none, card service stays off)" "" is_aimedb_key
	ask GAMES "Games to turn on: $all_games" all is_games
	[ "$GAMES" != all ] || GAMES=$all_games
	ask_yes REGISTERED_ONLY "Only let cabinets in that you added" yes
else
	step "Keeping the game server config in $etc"
	PUBLIC_IP=$(yaml_get $etc/core.yaml server hostname)
	REGISTERED_ONLY=no
	[ "$(yaml_get $etc/core.yaml server allow_unregistered_serials)" != False ] || REGISTERED_ONLY=yes
	GAMES=
	for g in $all_games; do
		if [ -f "$etc/$g.yaml" ] && [ "$(yaml_get "$etc/$g.yaml" server enable)" != False ]; then GAMES+="${GAMES:+ }$g"; fi
	done
fi
new_certs=no
if [ ! -s $certs/server.key ] || [ ! -s $certs/server.pem ] || [ ! -s $certs/billing.key ]; then
	new_certs=yes
	ask CERT_DIR "Folder with server.pem, server.key and billing.key (Enter makes new ones)" "" is_cert_dir
fi
if has_game idac && [ $new_config = yes ]; then
	ask IDAC_DATA "Initial D: game folder or time release JSON on this server (optional)" "" is_path_or_empty
fi
IDAC_DATA=${IDAC_DATA:-}
[ -z "$IDAC_DATA" ] || IDAC_DATA=$(realpath "$IDAC_DATA")
[ -z "${CERT_DIR:-}" ] || CERT_DIR=$(realpath "$CERT_DIR")

if [ $new_install = yes ]; then
	step "First cabinet"
	ask_yes ADD_CABINET "Add a cabinet now (you can add more later)" yes
	if [ "$ADD_CABINET" = yes ]; then
		ask ARCADE_NAME "Arcade name" "My Arcade" is_label
		ask KEYCHIP "Keychip id (Enter makes one)" "" is_keychip_or_empty
		note "Country: the region the game is set to. JPN for Japanese games, HKG or USA for export ones."
		ask COUNTRY "Country" JPN is_country
	fi
else
	ADD_CABINET=no
fi

new_web=no
if [ -f $webenv ]; then
	step "Keeping the website config in $webenv"
	WEBSITE=yes
	env_get() { sed -n "s/^$1=//p" $webenv | tail -n1 | tr -d "\"'\r"; }
	DOMAIN=$(env_get DOMAIN) CDN_URL=$(env_get CDN_URL) TURNSTILE_SITE_KEY=$(env_get TURNSTILE_SITE_KEY)
	CLOUDFLARE=no
	[ ! -f /etc/nginx/conf.d/cloudflare-realip.conf ] || CLOUDFLARE=yes
	is_domain "$DOMAIN" >/dev/null || die "$webenv has no valid DOMAIN"
else
	step "Website (Cozynet)"
	ask_yes WEBSITE "Install the website too (needs a domain)" no
fi
if [ "$WEBSITE" = yes ] && [ ! -f $webenv ]; then
	new_web=yes
	ask DOMAIN "Domain of the website" "" is_domain
	ask_yes CLOUDFLARE "Is the domain behind Cloudflare's proxy" yes
	if [ "$CLOUDFLARE" = yes ]; then
		note "Certificate: Cloudflare dashboard > SSL/TLS > Origin Server > Create Certificate."
	fi
	ask TLS_CERT "Certificate file (.pem) for $DOMAIN (Enter: self-signed)" "" is_path_or_empty
	if [ -n "$TLS_CERT" ]; then
		is_key_file() { [ -s "$1" ] || { echo "no file at '$1'"; return 1; }; }
		ask TLS_KEY "Its private key file" "" is_key_file
		openssl pkey -in "$TLS_KEY" -pubout -out /dev/null 2>/dev/null || die "can't read the key $TLS_KEY"
		[ "$(openssl x509 -in "$TLS_CERT" -noout -pubkey 2>/dev/null)" = "$(openssl pkey -in "$TLS_KEY" -pubout)" ] ||
			die "$TLS_CERT and $TLS_KEY don't belong together"
		TLS_CERT=$(realpath "$TLS_CERT") TLS_KEY=$(realpath "$TLS_KEY")
	fi
	note "Turnstile is Cloudflare's login captcha. It is free; Enter leaves it off."
	ask TURNSTILE_SITE_KEY "Turnstile site key" "" is_plain_or_empty
	if [ -n "$TURNSTILE_SITE_KEY" ]; then
		is_secret() { [ -n "$1" ] && is_plain_or_empty "$1" || { echo "the secret key is needed with a site key"; return 1; }; }
		ask_secret TURNSTILE_SECRET_KEY "Turnstile secret key" "" is_secret
	else
		TURNSTILE_SECRET_KEY=
	fi
	ask CDN_URL "Address of the folder that holds the <game>/assets folders with images, e.g. https://cdn.example.com/client (optional)" "" is_plain_or_empty
fi

step "Firewall"
ufw_on=no
if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then ufw_on=yes; fi
if [ $ufw_on = yes ]; then
	note "ufw is on; the ports of the games will be opened."
	FIREWALL=yes
else
	# Turning a firewall on under a server that already runs could cut something off.
	ask_yes FIREWALL "Turn on the firewall (ufw): opens ssh, the games and the website, blocks the rest" "$new_install"
fi

step "Summary"
note "Game server    $PUBLIC_IP, games: ${GAMES:-none}"
note "Cabinets       $([ "$REGISTERED_ONLY" = yes ] && echo "only those you add" || echo "anyone's")"
if [ $new_certs = yes ]; then note "Certificates   ${CERT_DIR:-a new set}"; fi
if [ "$WEBSITE" = yes ]; then note "Website        https://$DOMAIN"; else note "Website        no"; fi
note "Firewall       $FIREWALL"
if [ "$ASSUME_YES" != 1 ]; then
	ask_yes GO "Install now" yes
	[ "$GO" = yes ] || die "nothing was changed"
fi

# --- packages -------------------------------------------------------------

cd "$repo"
installing=1
step "Installing packages"
export DEBIAN_FRONTEND=noninteractive
aptlog=/var/log/cozynet-setup-apt.log
# A new server is often still updating itself: wait for that instead of failing.
apt_get() {
	apt-get -q -o DPkg::Lock::Timeout=600 --no-install-recommends "$@" >"$aptlog" 2>&1 </dev/null ||
		{ tail -n 30 "$aptlog" >&2; die "apt-get $1 failed; the whole log is in $aptlog"; }
}
apt_get update
pkgs=(postgresql openssl curl ca-certificates jq logrotate tar xz-utils git make)
[ "$FIREWALL" = no ] || pkgs+=(ufw)
if [ "$WEBSITE" = yes ]; then
	pkgs+=(cron)
	# nginx would try to take port 80 when it is installed; that port is Diana's.
	if ! command -v nginx >/dev/null; then
		systemctl mask nginx.service >/dev/null 2>&1
		pkgs+=(nginx)
	fi
	if [ ! -x /usr/bin/node ]; then
		v=$(apt-cache policy nodejs | awk '/Candidate:/ { print $2 }')
		if ! dpkg --compare-versions "${v:-0}" ge 22; then
			note "Node.js ${v:-} is too old here; using NodeSource's Node 24"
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
	command -v npm >/dev/null || apt_get install -y npm
	[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 22 ] || die "Node.js 22 or newer is needed; this is $(node --version)"
	[ "$(systemctl is-enabled nginx.service 2>/dev/null || true)" != masked ] || systemctl unmask nginx.service
	nv=$(nginx -v 2>&1 | sed 's/.*nginx\/\([0-9.]*\).*/\1/')
	dpkg --compare-versions "$nv" ge 1.25.1 || die "nginx 1.25.1 or newer is needed; this is $nv. Use Ubuntu 26.04 or Debian 13"
fi

# --- users, folders, config -----------------------------------------------

step "Config and certificates"
id diana >/dev/null 2>&1 || useradd --system --home /opt/diana --shell /usr/sbin/nologin diana
install -d -m 755 /opt/diana /opt/diana/releases
install -d -o root -g diana -m 750 $etc $certs
install -d -o diana -g diana /opt/diana/logs
umask 077
tmp=$(mktemp -d)

if [ $new_config = yes ]; then
	c=$tmp/core.yaml
	cp backend/config/example/core.yaml "$c"
	[ -n "$DB_PASSWORD" ] || DB_PASSWORD=$(openssl rand -hex 24)
	yaml_set "$c" server listen_address '"0.0.0.0"'
	yaml_set "$c" server hostname "\"$PUBLIC_IP\""
	yaml_set "$c" server name "\"$SERVER_NAME\""
	yaml_set "$c" server allow_unregistered_serials "$([ "$REGISTERED_ONLY" = yes ] && echo False || echo True)"
	yaml_set "$c" database password "\"$DB_PASSWORD\""
	[ -z "$CDN_URL" ] || yaml_set "$c" cdn public_url "\"$CDN_URL\""
	if [ -n "$AIMEDB_KEY" ]; then yaml_set "$c" aimedb key "\"$AIMEDB_KEY\""; else yaml_set "$c" aimedb enable False; fi
	for g in $all_games; do
		[ ! -f "$etc/$g.yaml" ] || continue
		cp "backend/config/example/$g.yaml" "$tmp/$g.yaml"
		has_game "$g" || yaml_set "$tmp/$g.yaml" server enable False
		[ "$g" != idac ] || yaml_set "$tmp/$g.yaml" server matching_host "\"$PUBLIC_IP\""
		install -o root -g diana -m 640 "$tmp/$g.yaml" "$etc/$g.yaml"
	done
	# Last: once core.yaml is there, the next run keeps the config.
	install -o root -g diana -m 640 "$c" $etc/core.yaml
	note "wrote $etc"
fi

if [ $new_certs = yes ]; then
	d=${CERT_DIR:-}
	if [ -z "$d" ]; then
		d=$tmp/cert
		mkdir "$d"
		# What the games trust: a CA that signed the billing server's certificate,
		# and the public half of the key that signs billing replies.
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
		note "made new certificates; the games' files are in /opt/diana/device"
	fi
	install -o root -g diana -m 640 "$d/server.pem" "$d/server.key" "$d/billing.key" $certs/
fi
umask 022

# --- database -------------------------------------------------------------

step "Database"
systemctl enable --now postgresql >/dev/null 2>&1
sql() { runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 "$@"; }
cd /
for i in $(seq 1 30); do ! sql -c 'SELECT 1' >/dev/null 2>&1 || break; [ "$i" -lt 30 ] || die "PostgreSQL doesn't answer"; sleep 1; done
dbhost=$(yaml_get $etc/core.yaml database host)
dbname=$(yaml_get $etc/core.yaml database name)
dbuser=$(yaml_get $etc/core.yaml database username)
[[ $dbname =~ ^[a-z_][a-z0-9_]*$ && $dbuser =~ ^[a-z_][a-z0-9_]*$ ]] || die "unexpected database name or user in $etc/core.yaml"
case $dbhost in
localhost | 127.0.0.1)
	others=$(sql -Atc "SELECT count(*) FROM pg_database WHERE NOT datistemplate AND datname NOT IN ('postgres', '$dbname')")
	pgconf=$(dirname "$(sql -Atc 'SHOW config_file')")
	if [ "$others" = 0 ] && [ -d "$pgconf/conf.d" ] && [ ! -f "$pgconf/conf.d/diana.conf" ]; then
		sed 's/^synchronous_commit.*/synchronous_commit = on/' "$repo/backend/deploy/postgres/postgresql.conf" >"$pgconf/conf.d/diana.conf"
		chmod 644 "$pgconf/conf.d/diana.conf"
		systemctl restart postgresql
		for i in $(seq 1 30); do ! sql -c 'SELECT 1' >/dev/null 2>&1 || break; sleep 1; done
	fi
	# Over stdin, so the password isn't in the process list.
	sql -v u="$dbuser" <<-SQL
		\set pw '$(yaml_get $etc/core.yaml database password | sed "s/[\\\\']/\\\\&/g")'
		SELECT format('CREATE ROLE %I LOGIN', :'u') WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'u') \gexec
		ALTER ROLE :"u" LOGIN PASSWORD :'pw';
	SQL
	[ "$(sql -Atc "SELECT count(*) FROM pg_database WHERE datname = '$dbname'")" = 1 ] ||
		runuser -u postgres -- createdb -O "$dbuser" "$dbname"
	;;
*) note "core.yaml uses the database on $dbhost; leaving it alone" ;;
esac
cd "$repo"

# --- services -------------------------------------------------------------

step "Services and backups"
install -o root -g root -m 755 backend/deploy/diana-release.sh /usr/local/sbin/diana-release
install -o root -g root -m 755 backend/deploy/backup/diana-backup.sh /usr/local/sbin/diana-backup
install -o root -g root -m 644 backend/deploy/systemd/diana.service backend/deploy/backup/diana-backup.service \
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

# --- build ----------------------------------------------------------------

step "Building (a few minutes)"
# As a user of its own: what npm packages run while building shouldn't be root.
builder=cozynet-build
id $builder >/dev/null 2>&1 || useradd --system --home $cache/home --shell /usr/sbin/nologin $builder
install -d -o $builder -g $builder -m 755 $cache $cache/home
rm -rf $cache/src
install -d -o $builder -g $builder $cache/src
tar -C "$repo" --exclude=node_modules --exclude='.env*' --exclude=./backend/bin --exclude=./backend/logs \
	--exclude=./backend/cert --exclude=./frontend/dist --exclude=./frontend/build -cf - ./backend ./frontend |
	runuser -u $builder -- tar -xf - --no-same-permissions -C $cache/src
build() { # build DIR COMMAND...
	local d=$1
	shift
	(cd "$d" && runuser -u $builder -- env -i HOME=$cache/home CI=1 \
		PATH="$cache/go/bin:$cache/pnpm/node_modules/.bin:/usr/local/bin:/usr/bin:/bin" "$@")
}

mem=$(awk '/^(MemTotal|SwapTotal):/ { n += $2 } END { print int(n / 1024) }' /proc/meminfo)
if [ "$mem" -lt 3000 ]; then
	note "little memory ($mem MB): using a temporary swap file while building"
	rm -f "$swap"
	(umask 077; dd if=/dev/zero of="$swap" bs=1M count=2048 status=none)
	mkswap "$swap" >/dev/null
	swapon "$swap" || warn "no swap file possible here; the build may run out of memory"
fi

gov=go$(awk '$1 == "go" { print $2 }' backend/go.mod)
if [ "$($cache/go/bin/go env GOVERSION 2>/dev/null || true)" != "$gov" ]; then
	note "downloading $gov"
	want=$(curl -fsSL 'https://go.dev/dl/?mode=json&include=all' |
		jq -r --arg f "$gov.linux-$goarch.tar.gz" '[.[].files[] | select(.filename == $f)][0].sha256 // empty')
	[ -n "$want" ] || die "go.dev has no $gov for $goarch"
	curl -fsSL "https://go.dev/dl/$gov.linux-$goarch.tar.gz" -o "$tmp/go.tgz"
	echo "$want  $tmp/go.tgz" | sha256sum -c --quiet || die "the download of $gov is damaged"
	rm -rf $cache/go
	tar -xzf "$tmp/go.tgz" --no-same-owner -C $cache
	rm -f "$tmp/go.tgz"
fi
build $cache/src/backend env CGO_ENABLED=0 GOTOOLCHAIN=local make build >"$tmp/go.log" 2>&1 ||
	{ tail -n 40 "$tmp/go.log" >&2; die "Diana didn't build"; }
note "built Diana"

if [ "$WEBSITE" = yes ]; then
	pnpm=$(jq -r '.packageManager' frontend/package.json)
	build $cache npm install --silent --no-fund --no-audit --prefix $cache/pnpm "${pnpm%%+*}"
	# The site's address of images and its captcha key end up in the browser bundle.
	web=$cache/src/frontend
	build "$web" pnpm install --frozen-lockfile --reporter=silent
	build "$web" env CDN_URL="$CDN_URL" TURNSTILE_SITE_KEY="$TURNSTILE_SITE_KEY" pnpm run build >"$tmp/web.log" 2>&1 ||
		{ tail -n 40 "$tmp/web.log" >&2; die "the website didn't build"; }
	build "$web" mkdir stage
	build "$web" cp -r dist build package.json pnpm-lock.yaml stage/
	build "$web/stage" pnpm install --prod --frozen-lockfile --config.node-linker=hoisted --reporter=silent
	build "$web/stage" find node_modules -name .bin -type d -prune -exec rm -rf {} +
	note "built the website"
fi
if [ -f "$swap" ]; then swapoff "$swap" 2>/dev/null || true; rm -f "$swap"; fi

# --- install --------------------------------------------------------------

sha=$(git -c safe.directory='*' rev-parse HEAD 2>/dev/null || openssl rand -hex 20)
rel=$(date -u +%Y%m%d-%H%M%S)-${sha::12}
# The release helpers want a root-owned tarball in /tmp when root runs them.
release() { # release HELPER TARBALL
	(cd / && env -u SUDO_USER "/usr/local/sbin/$1" install "$2" "$rel" 5)
}

step "Starting Diana"
tgz=$(mktemp /tmp/diana-setup.XXXXXX)
tar -czf "$tgz" --owner=0 --group=0 -C $cache/src/backend bin/diana bin/diana-db bin/diana-read data
if ! release diana-release "$tgz"; then
	rm -f "$tgz"
	if [ $new_install = yes ]; then # nothing to go back to
		systemctl stop diana || true
		rm -f /opt/diana/bin /opt/diana/data
	fi
	die "Diana didn't start; the log is above"
fi

if [ "$FIREWALL" = yes ]; then
	step "Firewall"
	if [ $ufw_on = no ]; then
		# Every port ssh is set to or listens on, so nobody is locked out.
		install -d -m 755 /run/sshd
		ports=$({
			sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }'
			ss -Hltnp | awk '/"sshd"/ { sub(/.*:/, "", $4); print $4 }'
		} | sort -un)
		for p in ${ports:-22}; do ufw allow "$p/tcp" comment ssh >/dev/null; done
		[ ! -d /sys/class/net/tailscale0 ] || ufw allow in on tailscale0 >/dev/null
	fi
	ufw allow 80/tcp comment diana >/dev/null
	ufw allow 8443/tcp comment diana-billing >/dev/null
	ufw allow 22345/tcp comment diana-aimedb >/dev/null
	if has_game idac; then ufw allow 20001:20002/udp comment diana-idac-echo >/dev/null; fi
	if [ "$WEBSITE" = yes ] && [ "$CLOUDFLARE" = no ]; then ufw allow 443/tcp comment cozynet >/dev/null; fi
	[ $ufw_on = yes ] || ufw --force enable >/dev/null
	ufw status | sed 's/^/   /'
fi

if [ "$ADD_CABINET" = yes ]; then
	step "First cabinet"
	ARCADE_NAME=$ARCADE_NAME KEYCHIP=$KEYCHIP COUNTRY=$COUNTRY scripts/add-cabinet.sh --yes
fi

if [ -n "$IDAC_DATA" ]; then
	step "Initial D time release data"
	(cd "$tmp" && CFG_core_server_log_dir=$tmp /opt/diana/bin/diana-read --config $etc --workdir "$tmp" \
		--game SDGT --version 5 --binfolder "$IDAC_DATA") || warn "not imported; the game uses the data in its own files until you do"
fi

if [ "$WEBSITE" = yes ]; then
	step "Website"
	id cozynet >/dev/null 2>&1 || useradd --system --home /nonexistent --shell /usr/sbin/nologin cozynet
	install -d -o root -g cozynet -m 755 /opt/cozynet /opt/cozynet/releases
	install -d -o root -g root -m 700 /etc/cozynet
	install -o root -g root -m 755 frontend/deploy/cozynet-release.sh /usr/local/sbin/cozynet-release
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
	if [ $new_web = yes ]; then
		e=$tmp/cozynet.env
		(umask 077; cp frontend/deploy/cozynet.env.example "$e")
		env_set() { ENV_VALUE=$2 awk -v k="$1" 'index($0, k "=") == 1 { print k "=" ENVIRON["ENV_VALUE"]; next } { print }' "$e" >"$e.new" && mv "$e.new" "$e"; }
		env_set DOMAIN "$DOMAIN"
		env_set JWT_SECRET "$(openssl rand -hex 32)"
		env_set RATELIMIT_KEY "$(openssl rand -hex 32)"
		env_set PGDATABASE "$dbname"
		env_set TURNSTILE_SITE_KEY "$TURNSTILE_SITE_KEY"
		env_set TURNSTILE_SECRET_KEY "$TURNSTILE_SECRET_KEY"
		env_set CDN_URL "$CDN_URL"
		install -o root -g root -m 600 "$e" $webenv
	fi
	systemctl daemon-reload
	systemctl enable cozynet >/dev/null 2>&1
	tgz=$(mktemp /tmp/cozynet-setup.XXXXXX)
	tar -czf "$tgz" --hard-dereference --owner=0 --group=0 -C $cache/src/frontend/stage dist build node_modules package.json pnpm-lock.yaml
	release cozynet-release "$tgz" || { rm -f "$tgz"; die "the website didn't start; the log is above"; }

	ssl=/etc/ssl/cloudflare/$DOMAIN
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
	[ -f $site ] || sed "s/example\.com/$DOMAIN/g" frontend/deploy/nginx/cozynet.conf >$site
	ln -sf $site /etc/nginx/sites-enabled/cozynet.conf
	rm -f /etc/nginx/sites-enabled/default # its port 80 is Diana's
	nginx -t 2>"$tmp/nginx.log" || { cat "$tmp/nginx.log" >&2; die "nginx doesn't accept the config"; }
	systemctl enable nginx >/dev/null 2>&1
	systemctl restart nginx
	if [ "$CLOUDFLARE" = yes ]; then
		if [ "$FIREWALL" = yes ]; then
			# Only Cloudflare may reach 443; refreshed every month.
			install -m 755 frontend/deploy/update-cloudflare-ips.sh /usr/local/sbin/update-cloudflare-ips.sh
			echo '0 4 1 * * root /usr/local/sbin/update-cloudflare-ips.sh' >/etc/cron.d/cloudflare-ips
			/usr/local/sbin/update-cloudflare-ips.sh
		else
			install -m 644 frontend/deploy/nginx/cloudflare-realip.conf /etc/nginx/conf.d/
			systemctl reload nginx
		fi
	fi
	code=$(curl -sk -o /dev/null -w '%{http_code}' --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/" || true)
	[ "$code" = 200 ] || warn "nginx answers $code for https://$DOMAIN/ instead of 200; see /var/log/nginx/cozynet.error.log"
fi

# --- done -----------------------------------------------------------------

step "Done"
note "Diana runs on $PUBLIC_IP. Set this in each game's segatools.ini (or run scripts/setup-game.sh on the PC):"
note "  [dns]"
note "  default=$PUBLIC_IP"
if [ $new_certs = yes ] && [ -z "${CERT_DIR:-}" ]; then
	note "Copy ca.crt and billing.pub from /opt/diana/device into the DEVICE folder of every game."
fi
if [ "$(yaml_get $etc/core.yaml aimedb enable)" = False ]; then
	warn "the card service is off: set aimedb.key and aimedb.enable in $etc/core.yaml, then: systemctl restart diana"
fi
if [ "$WEBSITE" = yes ]; then
	note "Website: https://$DOMAIN"
	if [ $new_web = yes ]; then
		if [ "$CLOUDFLARE" = yes ]; then
			note "  In Cloudflare: add A records for $DOMAIN and www to $PUBLIC_IP (proxied), and set SSL/TLS to $([ "${self_signed:-}" = yes ] && echo Full || echo "Full (strict)")."
		else
			note "  Point $DOMAIN (an A record) at $PUBLIC_IP."
			if [ "${self_signed:-}" = yes ]; then warn "the certificate is self-signed, so browsers will warn; replace $ssl.pem and .key, then: systemctl reload nginx"; fi
		fi
		note "  Sign up there with the access code of a card that was used in a game, then: sudo scripts/make-admin.sh <username>"
	fi
fi
note "Your VPS provider may have its own firewall: open TCP 80, 8443, 22345$(has_game idac && echo " and UDP 20001-20002")$([ "$WEBSITE" = yes ] && echo ", and TCP 443") there too."
note "Config: $etc (then: systemctl restart diana)   Logs: journalctl -u diana -f   Backups: /var/backups/diana"
note "Another cabinet: sudo scripts/add-cabinet.sh"
