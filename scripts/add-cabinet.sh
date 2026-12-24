#!/usr/bin/env bash
# Adds a cabinet (its keychip) to Diana's database. Run it on the server.
#
#   sudo scripts/add-cabinet.sh
#
# Asks for what it needs. A keychip that is already there gets the new country.
# Or give the answers: ARCADE_NAME, KEYCHIP (empty: makes one), COUNTRY, and
# --yes to take the defaults for the rest. An arcade with the same name is used
# again.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/lib.sh
case ${1:-} in
"") ;;
-y | --yes) ASSUME_YES=1 ;;
*) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; [[ $1 == -h || $1 == --help ]]; exit ;;
esac
[ "$(id -u)" = 0 ] || die "run it with sudo"
need_terminal
core=/opt/diana/config/core.yaml
[ -f $core ] || die "Diana isn't installed here (no $core); run scripts/install.sh first"
case $(yaml_get $core database host) in localhost | 127.0.0.1) ;; *) die "the database isn't on this server" ;; esac
db=$(yaml_get $core database name)

ask ARCADE_NAME "Arcade name" "My Arcade" is_label
ask KEYCHIP "Keychip id (Enter makes one)" "" is_keychip_or_empty
[ "$ASSUME_YES" = 1 ] || note "Country: the region the game is set to. JPN for Japanese games, HKG or USA for export ones."
ask COUNTRY "Country" JPN is_country

if [ -z "$KEYCHIP" ]; then KEYCHIP=A69E-01A$(printf %08d "$(shuf -i 1-99999999 -n 1 --random-source=/dev/urandom)"); fi
serial=${KEYCHIP//-/} # stored without the hyphen
cd /
runuser -u postgres -- psql -X -q -v ON_ERROR_STOP=1 -d "$db" -v name="$ARCADE_NAME" -v serial="$serial" -v country="$COUNTRY" >/dev/null <<'SQL'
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
note "Cabinet added: $ARCADE_NAME, $COUNTRY. In the game's segatools.ini:"
note "  [keychip]"
note "  id=${serial:0:4}-${serial:4}"
