#!/usr/bin/env bash
# Installs a Cozynet release on the server. Runs as root.
#
#   cozynet-release install <tarball> <release-id> [keep]
#   cozynet-release rollback
#   cozynet-release status
#
# The CI deploy job uploads a tarball built in GitHub Actions and calls this
# through sudo, so the deploy user only has sudo rights for this one command.
# scripts/setup-server.sh installs it as /usr/local/sbin/cozynet-release and
# adds the sudoers rule. Run that again whenever this file changes: the copy in
# /usr/local/sbin is what runs, never the one inside a release.
#
# install:
#   1. checks the tarball (owned by the calling user, only dist/, build/,
#      node_modules/, package.json and pnpm-lock.yaml, no links, no "..")
#      and unpacks it to /opt/cozynet/releases/<release-id>, owned by
#      root:cozynet so the service can read it but not change it
#   2. points /opt/cozynet/current at it and restarts cozynet
#   3. waits for /api/ on 127.0.0.1:3000 to answer 401 (up, not logged in)
#   4. if it doesn't, points current back and removes the new release
#   5. keeps the newest [keep] releases (default 5)
set -euo pipefail

base=/opt/cozynet
releases=$base/releases
service=cozynet
url=http://127.0.0.1:3000/api/

die() { echo "cozynet-release: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run it with sudo"

# Empty before the first release.
current() { if [ -L $base/current ]; then basename "$(readlink -f $base/current)"; fi; }

switch() { ln -sfn "releases/$1" "$base/current.new" && mv -T "$base/current.new" "$base/current"; }

healthy() {
	local i code
	systemctl restart $service
	for i in $(seq 1 30); do
		sleep 0.5
		systemctl is-active --quiet $service || continue
		code=$(curl -s -o /dev/null -w '%{http_code}' $url || true)
		[ "$code" = 401 ] && return 0
	done
	return 1
}

put_back() {
	echo "Putting back $1" >&2
	switch "$1"
	if healthy; then echo "cozynet is running $1 again" >&2; else echo "cozynet did not come up on $1 either" >&2; fi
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
	[ -n "$cur" ] || die "no release installed"
	prev=$(ls -1 $releases | sort | grep -B1 -x "$cur" | head -n1)
	[ -n "$prev" ] && [ "$prev" != "$cur" ] || die "no release before $cur"
	echo "Rolling back $cur -> $prev"
	switch "$prev"
	healthy || die "cozynet did not come up on $prev"
	echo "OK: cozynet running $prev"
	exit 0
	;;
install) ;;
*) die "usage: cozynet-release install <tarball> <release-id> [keep] | rollback | status" ;;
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

# Only regular files and directories in the expected places.
long=$(tar --force-local -tvzf "$staged") || die "can't read $tarball"
names=$(tar --force-local -tzf "$staged")
bad=$(awk '$1 !~ /^[-d]/' <<<"$long")
[ -z "$bad" ] || die "tarball has links or special files: $(head -n3 <<<"$bad")"
bad=$(grep -Ev '^((dist|build|node_modules)(/.*)?|package\.json|pnpm-lock\.yaml)$' <<<"$names" || true)
[ -z "$bad" ] || die "unexpected paths in tarball: $(head -n3 <<<"$bad")"
if grep -Eq '(^|/)\.\.(/|$)' <<<"$names"; then die "tarball has .. in a path"; fi
for f in build/server.js dist/index.html package.json; do
	grep -qx "$f" <<<"$names" || die "tarball is missing $f"
done

cur=$(current)
echo "Unpacking $rel"
install -d -o root -g $service -m 755 "$releases/$rel"
tar --force-local -xzf "$staged" --no-same-owner --no-same-permissions -C "$releases/$rel"
rm -f -- "$tarball"
chown -R root:$service "$releases/$rel"
chmod -R u=rwX,g=rX,o= "$releases/$rel"
chmod 755 "$releases/$rel"
chmod -R a+rX "$releases/$rel/dist"

echo "Switching ${cur:-nothing} -> $rel"
switch "$rel"
if healthy; then
	echo "OK: cozynet running $rel"
else
	echo "cozynet did not come up on $rel. Last log lines:" >&2
	journalctl -u $service -n 30 --no-pager >&2 || true
	if [ -n "$cur" ]; then put_back "$cur"; else rm -f $base/current; systemctl stop $service || true; fi
	rm -rf -- "${releases:?}/$rel"
	echo "removed $rel" >&2
	exit 1
fi

# Keep the newest $keep releases, never the one in use.
{ ls -1 $releases | sort -r | tail -n +$((keep + 1)) | grep -vx "$rel" || true; } | while read -r old; do
	rm -rf -- "${releases:?}/$old"
	echo "removed old release $old"
done
