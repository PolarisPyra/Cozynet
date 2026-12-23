#!/usr/bin/env bash
# Installs a Diana release on the server. Runs as root.
#
#   diana-release install <tarball> <release-id> [keep]
#   diana-release rollback
#   diana-release status
#
# The CI deploy job uploads a tarball built in GitHub Actions and calls this
# through sudo, so the deploy user only has sudo rights for this one command,
# not a root shell. scripts/setup-server.sh installs it as
# /usr/local/sbin/diana-release and adds the sudoers rule. Run that again
# whenever this file changes: the copy in /usr/local/sbin is what runs, never
# the one inside a release.
#
# install:
#   1. checks the tarball (under /tmp, owned by the calling user, only bin/ and
#      data/ entries, no links, no ".."), copies it to a root-only staging dir,
#      and unpacks it to /opt/diana/releases/<release-id>
#   2. backs up the database (diana-backup.service, pg_dump) and stops if
#      the backup fails
#   3. switches /opt/diana/{bin,data} to the new release and runs
#      diana-db migrate as the diana user
#   4. restarts Diana and waits for 200 on http://127.0.0.1/
#   5. if migrate or the health check fails, switches back to the previous
#      release and exits 1
#   6. keeps the newest [keep] releases (default 5)
set -euo pipefail

base=/opt/diana
releases=$base/releases
service=diana

die() { echo "diana-release: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run it with sudo"

current() { basename "$(dirname "$(readlink -f $base/bin)")"; }

switch() {
	local d
	for d in bin data; do ln -sfn "$releases/$1/$d" "$base/$d.new" && mv -T "$base/$d.new" "$base/$d"; done
}

healthy() {
	local i code
	systemctl restart $service
	for i in $(seq 1 30); do
		sleep 0.5
		systemctl is-active --quiet $service || continue
		code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/ || true)
		[ "$code" = 200 ] && return 0
	done
	return 1
}

put_back() {
	echo "Putting back $1" >&2
	switch "$1"
	if healthy; then echo "diana is running $1 again" >&2; else echo "diana did not come up on $1 either" >&2; fi
}

cmd=${1:-}
case $cmd in
status)
	echo "current: $(current)"
	ls -1 $releases | sort
	exit 0
	;;
rollback)
	cur=$(current)
	prev=$(ls -1 $releases | sort | grep -B1 -x "$cur" | head -n1)
	[ -n "$prev" ] && [ "$prev" != "$cur" ] || die "no release before $cur"
	echo "Rolling back $cur -> $prev"
	switch "$prev"
	healthy || die "diana did not come up on $prev"
	echo "OK: diana running $prev"
	exit 0
	;;
install) ;;
*) die "usage: diana-release install <tarball> <release-id> [keep] | rollback | status" ;;
esac

tarball=${2:-}
rel=${3:-}
keep=${4:-5}
[[ $rel =~ ^[0-9]{8}-[0-9]{6}-[0-9a-f]{7,40}$ ]] || die "bad release id: $rel"
[[ $keep =~ ^[1-9][0-9]?$ ]] || die "bad keep: $keep"
[[ $tarball == /tmp/* ]] && [[ ! $tarball =~ (^|/)\.\.(/|$) ]] || die "tarball must be an absolute path under /tmp"
[ -f "$tarball" ] && [ ! -L "$tarball" ] || die "no tarball at $tarball"
caller=${SUDO_USER:-root}
owner=$(stat -c %U "$tarball")
[ "$owner" = "$caller" ] || die "tarball is owned by $owner, not $caller"
[ ! -e "$releases/$rel" ] || die "release $rel already exists"

stage=$(mktemp -d "$base/.stage.XXXXXX")
chown root:root "$stage"
chmod 700 "$stage"
trap 'rm -rf -- "$stage"' EXIT

staged="$stage/release.tgz"
cp --no-dereference --preserve=ownership -- "$tarball" "$staged"
[ -f "$staged" ] && [ ! -L "$staged" ] || die "staged tarball is not a regular file"
staged_owner=$(stat -c %U "$staged")
[ "$staged_owner" = "$caller" ] || die "staged tarball is owned by $staged_owner, not $caller"
chown root:root "$staged"
chmod 600 "$staged"

# Only regular files and directories under bin/ and data/.
long=$(tar --force-local -tvzf "$staged") || die "can't read $tarball"
names=$(tar --force-local -tzf "$staged")
bad=$(awk '$1 !~ /^[-d]/' <<<"$long")
[ -z "$bad" ] || die "tarball has links or special files: $(head -n3 <<<"$bad")"
bad=$(grep -Ev '^(bin/(diana|diana-db|diana-read)|data(/.*)?)$' <<<"$names" || true)
[ -z "$bad" ] || die "unexpected paths in tarball: $(head -n3 <<<"$bad")"
if grep -Eq '(^|/)\.\.(/|$)' <<<"$names"; then die "tarball has .. in a path"; fi
for f in bin/diana bin/diana-db bin/diana-read; do
	grep -qx "$f" <<<"$names" || die "tarball is missing $f"
done

cur=$(current)
echo "Unpacking $rel"
install -d -m 755 "$releases/$rel"
tar --force-local -xzf "$staged" --no-same-owner --no-same-permissions -C "$releases/$rel"
rm -f -- "$tarball"
chown -R root:root "$releases/$rel"
chmod -R u+rwX,go+rX,go-w "$releases/$rel"
chmod 755 "$releases/$rel"/bin/*

echo "Backing up the database"
if ! systemctl start diana-backup.service; then
	journalctl -u diana-backup.service -n 20 --no-pager >&2 || true
	rm -rf -- "${releases:?}/$rel"
	die "backup failed, nothing changed"
fi
journalctl -u diana-backup.service -n 5 --no-pager -o cat 2>/dev/null | grep '^wrote' | tail -n1 || true

echo "Switching $cur -> $rel"
switch "$rel"
echo "Applying migrations"
if ! runuser -u diana -- $base/bin/diana-db -c $base/config migrate; then
	echo "migrate failed" >&2
	switch "$cur"
	rm -rf -- "${releases:?}/$rel"
	die "switched back to $cur and removed $rel; diana was not restarted"
fi
runuser -u diana -- $base/bin/diana-db -c $base/config version

if healthy; then
	echo "OK: diana running $rel"
else
	echo "diana did not come up on $rel. Last log lines:" >&2
	journalctl -u $service -n 30 --no-pager >&2 || true
	put_back "$cur"
	rm -rf -- "${releases:?}/$rel"
	echo "removed $rel" >&2
	exit 1
fi

# Keep the newest $keep releases, never the one in use.
{ ls -1 $releases | sort -r | tail -n +$((keep + 1)) | grep -vx "$rel" || true; } | while read -r old; do
	rm -rf -- "${releases:?}/$old"
	echo "removed old release $old"
done
