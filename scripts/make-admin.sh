#!/usr/bin/env bash
# Makes a website account an admin. Run it on the server.
#
#   sudo scripts/make-admin.sh <username>
#
# Without a username it lists the accounts. The account has to exist: sign up on
# the website first, with the access code of a card that was used in a game.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/lib.sh
[ "$(id -u)" = 0 ] || die "run it with sudo"
core=/opt/diana/config/core.yaml
[ -f $core ] || die "Diana isn't installed here (no $core); run scripts/install.sh first"
case $(yaml_get $core database host) in localhost | 127.0.0.1) ;; *) die "the database isn't on this server" ;; esac
db=$(yaml_get $core database name)
cd /
sql() { runuser -u postgres -- psql -X -At -v ON_ERROR_STOP=1 -d "$db" "$@"; }
if [ -z "${1:-}" ]; then
	echo "Accounts (* is an admin):"
	sql -c "SELECT '  ' || username || CASE WHEN permissions = 2 THEN ' *' ELSE '' END FROM aime_user WHERE username IS NOT NULL ORDER BY username"
	exit
fi
got=$(sql -q -v name="$1" <<<"UPDATE aime_user SET permissions = 2 WHERE lower(username) = lower(:'name') RETURNING username;")
[ -n "$got" ] || die "no account named $1"
note "$got is an admin now. Log out and in again on the website."
