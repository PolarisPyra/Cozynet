#!/usr/bin/env bash
# Copy the game configs (chuni.yaml, ongeki.yaml, mai2.yaml, cardmaker.yaml)
# from the Python prod server to the Go server.
#
# Run it from a machine that can ssh to both hosts. The files go straight from
# one host to the other through ssh; their contents are never printed, only
# whether each one changed. The current files on the Go server are backed up
# first. core.yaml is never copied: the Go server's core.yaml points at
# Postgres and has its own listen settings.
#
#   SRC=old DST=vps deploy/sync-config.sh            # copy, then restart by hand
#   SRC=old DST=vps deploy/sync-config.sh --restart  # copy and restart diana
#   SRC=old DST=vps deploy/sync-config.sh --dry-run  # only say which files differ
#
# Settings (environment variables):
#   SRC=      SRC_DIR=/srv/artemis/app/config      ssh host and dir to copy from (required)
#   DST=      DST_DIR=/opt/diana/config            ssh host and dir to copy to (required)
#   BACKUP_DIR=/opt/diana/config-backups           where old files are kept
#   FILES="chuni.yaml ongeki.yaml mai2.yaml cardmaker.yaml"
#   SERVICE=diana  DST_OWNER=root  DST_GROUP=diana
#
# sudo on the Go server may ask for your password (ssh -t is used for that).
set -euo pipefail

SRC=${SRC:-}
SRC_DIR=${SRC_DIR:-/srv/artemis/app/config}
DST=${DST:-}
DST_DIR=${DST_DIR:-/opt/diana/config}
BACKUP_DIR=${BACKUP_DIR:-/opt/diana/config-backups}
FILES=${FILES:-"chuni.yaml ongeki.yaml mai2.yaml cardmaker.yaml"}
SERVICE=${SERVICE:-diana}
DST_OWNER=${DST_OWNER:-root}
DST_GROUP=${DST_GROUP:-diana}
SSH=${SSH:-ssh}
SUDO=${SUDO-sudo}

usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; }

dry_run=0
restart=0
while [ $# -gt 0 ]; do
	case $1 in
	-n | --dry-run) dry_run=1 ;;
	-r | --restart) restart=1 ;;
	-h | --help) usage; exit 0 ;;
	*) usage >&2; exit 2 ;;
	esac
	shift
done

[ -n "$SRC" ] && [ -n "$DST" ] || { echo "set SRC and DST to the ssh names of the old and the new server" >&2; exit 2; }
read -r -a files <<<"$FILES"
[ ${#files[@]} -gt 0 ] || { echo "FILES is empty" >&2; exit 2; }
for f in "${files[@]}"; do
	if [ "$f" = core.yaml ]; then
		echo "refusing to copy core.yaml: the Go server keeps its own" >&2
		exit 2
	fi
	if ! [[ $f =~ ^[A-Za-z0-9_-][A-Za-z0-9._-]*\.yaml$ ]]; then
		echo "not a plain yaml file name: $f" >&2
		exit 2
	fi
done

# 1. Stage the files in a private temp dir on the Go server (no sudo needed).
stage=$($SSH "$DST" 'umask 077 && mktemp -d /tmp/diana-config.XXXXXX')
[ -n "$stage" ] || { echo "could not create a temp dir on $DST" >&2; exit 1; }
cleanup() { $SSH "$DST" "rm -rf $(printf %q "$stage")" || true; }
trap cleanup EXIT

echo "Copying ${files[*]} from $SRC:$SRC_DIR to $DST"
$SSH "$SRC" "cd $(printf %q "$SRC_DIR") && tar cf - -- ${files[*]}" |
	$SSH "$DST" "tar xf - -C $(printf %q "$stage")"

# 2. Compare, back up, install and restart on the Go server, as root.
# shellcheck disable=SC2016
remote='
set -eu
stage=$1 dst=$2 backups=$3 owner=$4 group=$5 service=$6 dry_run=$7 restart=$8 sudo=$9
shift 9
# Ask for the sudo password once, up front; stop if sudo does not work.
if [ -n "$sudo" ] && ! $sudo -v; then
	echo "sudo failed on $(hostname); nothing installed" >&2
	exit 1
fi
changed=""
for f in "$@"; do
	if [ ! -s "$stage/$f" ]; then
		echo "$f: missing or empty in the copy, nothing installed" >&2
		exit 1
	fi
	if $sudo test ! -e "$dst/$f"; then
		echo "  new        $f"
		changed="$changed $f"
	elif $sudo cmp -s "$stage/$f" "$dst/$f"; then
		echo "  unchanged  $f"
	else
		echo "  changed    $f"
		changed="$changed $f"
	fi
done
if [ "$dry_run" = 1 ]; then
	echo "Dry run: nothing installed."
	exit 0
fi
if [ -z "$changed" ]; then
	echo "Everything is up to date."
else
	ts=$(date +%Y%m%d-%H%M%S)
	$sudo install -d -m 700 "$backups/$ts"
	for f in $changed; do
		if $sudo test -e "$dst/$f"; then $sudo cp -p "$dst/$f" "$backups/$ts/$f"; fi
		$sudo install -o "$owner" -g "$group" -m 640 "$stage/$f" "$dst/$f"
	done
	echo "Installed:$changed"
	echo "Old files saved in $backups/$ts (put one back with: sudo install -o $owner -g $group -m 640 $backups/$ts/<file> $dst/)"
fi
if [ "$restart" = 1 ]; then
	if [ -z "$changed" ]; then
		echo "Not restarting: nothing changed."
		exit 0
	fi
	$sudo systemctl restart "$service"
	sleep 3
	if $sudo systemctl is-active --quiet "$service"; then
		echo "$service restarted and running."
	else
		echo "$service failed to start. Last log lines:" >&2
		$sudo journalctl -u "$service" -n 20 --no-pager | grep -v "Hashed v" >&2 || true
		exit 1
	fi
elif [ -n "$changed" ]; then
	echo "Restart to load them: sudo systemctl restart $service"
fi
'
args=("$stage" "$DST_DIR" "$BACKUP_DIR" "$DST_OWNER" "$DST_GROUP" "$SERVICE" "$dry_run" "$restart" "$SUDO" "${files[@]}")
$SSH -t "$DST" "bash -c $(printf %q "$remote") sync-config $(printf '%q ' "${args[@]}")"
