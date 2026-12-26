#!/usr/bin/env bash
# Points a game on this PC at your server. Run it as yourself, on Linux:
#
#   scripts/setup-game.sh [game folder]
#
# It sets the server address and the keychip in the game's segatools.ini, and
# checks that this PC can reach the server. For Initial D THE ARCADE it also
# fixes what stops the game under Wine or Proton. Every file it changes gets a
# .bak next to it first. On Windows, edit the two lines in segatools.ini
# yourself: [dns] default= and [keychip] id=.
#
# Answers can be given as variables: GAME_DIR, SERVER_IP, KEYCHIP, DEVICE_DIR,
# PATCH_AMDAEMON (yes/no), and --yes keeps what the ini has for the rest.
set -euo pipefail
. "$(dirname "$(readlink -f "$0")")/lib.sh"
case ${1:-} in
-y | --yes) ASSUME_YES=1; shift ;;
-h | --help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; exit ;;
esac
[ "$(id -u)" != 0 ] || die "run it without sudo"
need_terminal
export LC_ALL=C # segatools.ini isn't always UTF-8

# ini_get FILE SECTION KEY / ini_set FILE SECTION KEY VALUE (keeps CRLF)
ini_get() {
	awk -v s="[$2]" -v k="$3" '
		{ sub(/\r$/, "") }
		/^\[/ { on = (index($0, s) == 1) }
		on && index($0, k "=") == 1 { print substr($0, length(k) + 2); exit }' "$1"
}
ini_set() {
	local tmp
	tmp=$(mktemp)
	awk -v s="[$2]" -v k="$3" -v v="$4" '
		{ cr = sub(/\r$/, "") ? "\r" : "" }
		/^\[/ {
			if (on && !done) { print k "=" v cr; done = 1 }
			on = (index($0, s) == 1)
		}
		on && !done && index($0, k "=") == 1 { $0 = k "=" v; done = 1 }
		{ print $0 cr }
		END {
			if (!done && !on) print s cr
			if (!done) print k "=" v cr
		}' "$1" >"$tmp"
	cat "$tmp" >"$1"
	rm -f "$tmp"
}
backup() { [ -e "$1.bak" ] || cp -p -- "$1" "$1.bak"; }

is_game_dir() { [ -n "$1" ] && [ -d "$1" ] || { echo "no folder at '$1'"; return 1; }; }
[ -z "${1:-}" ] || GAME_DIR=$1
ask GAME_DIR "Game folder" "" is_game_dir
GAME_DIR=$(realpath "$GAME_DIR")
mapfile -t inis < <(find "$GAME_DIR" -maxdepth 6 -iname segatools.ini -type f | sort)
[ "${#inis[@]}" -gt 0 ] || die "no segatools.ini in $GAME_DIR; install segatools first"
ini=${inis[0]}
if [ "${#inis[@]}" -gt 1 ]; then
	for i in "${!inis[@]}"; do note "$((i + 1))  ${inis[$i]#"$GAME_DIR"/}"; done
	is_choice() { [[ $1 =~ ^[0-9]{1,3}$ ]] && [ "$1" -ge 1 ] && [ "$1" -le "${#inis[@]}" ] || { echo "a number from the list"; return 1; }; }
	ask INI_NUMBER "Which one" 1 is_choice
	ini=${inis[INI_NUMBER - 1]}
fi
[ -w "$ini" ] || die "can't write $ini"
dir=$(dirname "$ini")
note "using $ini"

have=$(ini_get "$ini" dns default)
is_server_host "$have" >/dev/null || have=
ask SERVER_IP "Address or domain of your server" "$have" is_server_host
have=$(ini_get "$ini" keychip id)
is_keychip "$have" >/dev/null || have=
ask KEYCHIP "Keychip id (from scripts/add-cabinet.sh on the server)" "$have" is_keychip
KEYCHIP=${KEYCHIP//-/}
KEYCHIP=${KEYCHIP:0:4}-${KEYCHIP:4}
is_device_dir() {
	[ -n "$1" ] || return 0
	[ -s "$1/ca.crt" ] && [ -s "$1/billing.pub" ] || { echo "no ca.crt and billing.pub in $1"; return 1; }
}
ask DEVICE_DIR "Folder with the server's ca.crt and billing.pub (Enter keeps the game's)" "" is_device_dir

step "segatools.ini"
backup "$ini"
ini_set "$ini" dns default "$SERVER_IP"
ini_set "$ini" keychip id "$KEYCHIP"
note "[dns] default=$SERVER_IP"
note "[keychip] id=$KEYCHIP"
if [ -n "$DEVICE_DIR" ]; then
	mkdir -p "$dir/DEVICE"
	for f in ca.crt billing.pub; do
		[ ! -e "$dir/DEVICE/$f" ] || backup "$dir/DEVICE/$f"
		cp -- "$DEVICE_DIR/$f" "$dir/DEVICE/$f"
	done
	note "copied ca.crt and billing.pub to $dir/DEVICE"
fi

amd=$(dirname "$dir")/AMDaemon
idac=no
if [ -f "$amd/amdaemon.exe" ] && [ -d "$(dirname "$dir")/WindowsNoEditor/GameProject" ]; then idac=yes; fi
if [ $idac = yes ]; then
	step "Initial D under Wine or Proton"
	# segatools sends the game's temp folder here but doesn't make it (error 0800).
	mkdir -p "$dir/appdata/USERPROFILE/temp"
	# amdaemon looks for DEVICE in its own folder (error 0949).
	if [ ! -e "$amd/DEVICE" ] && [ ! -L "$amd/DEVICE" ]; then ln -s "../$(basename "$dir")/DEVICE" "$amd/DEVICE"; fi
	note "temp and DEVICE folders are in place"
	if grep -aq SeTimeZonePrivilege "$amd/amdaemon.exe"; then
		note "Wine has no SeTimeZonePrivilege, which amdaemon.exe asks for (error 8114)."
		ask_yes PATCH_AMDAEMON "Change that name in amdaemon.exe to SeShutdownPrivilege (keeps a .bak)" yes
		if [ "$PATCH_AMDAEMON" = yes ]; then
			backup "$amd/amdaemon.exe"
			# Both names have the same length, so nothing moves.
			sed -i 's/SeTimeZonePrivilege/SeShutdownPrivilege/' "$amd/amdaemon.exe"
			note "patched; undo with: mv amdaemon.exe.bak amdaemon.exe"
		fi
	fi
fi

step "Reaching $SERVER_IP"
bad=0
code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' "http://$SERVER_IP/" || true)
if [ "$code" = 200 ]; then note "game server (TCP 80): ok"; else warn "game server (TCP 80): no answer"; bad=1; fi
if is_domain "$SERVER_IP" >/dev/null 2>&1; then
	hcode=$(curl -s -m 10 -o /dev/null -w '%{http_code}' "https://$SERVER_IP/" || true)
	if [ "$hcode" = 200 ]; then note "title HTTPS (TCP 443): ok"; else warn "title HTTPS (TCP 443): got ${hcode:-no answer}"; fi
fi
for p in "8443 billing" "22345 cards"; do
	if timeout 10 bash -c ": </dev/tcp/$SERVER_IP/${p% *}" 2>/dev/null; then note "${p#* } (TCP ${p% *}): ok"; else warn "${p#* } (TCP ${p% *}): closed"; bad=1; fi
done
if [ $idac = yes ] && command -v python3 >/dev/null; then
	python3 -I - "$SERVER_IP" <<-'PY' || bad=1
		import socket, sys
		failed = False
		for port in (20001, 20002):
		    ok = False
		    for _ in range(3):
		        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
		            s.settimeout(2)
		            try:
		                s.sendto(b"ping", (sys.argv[1], port))
		                ok = s.recvfrom(64)[0] == b"ping"
		            except OSError:
		                pass
		        if ok:
		            break
		    print(f"   echo (UDP {port}): ok" if ok else f"!  echo (UDP {port}): no answer")
		    failed |= not ok
		sys.exit(failed)
	PY
fi
if [ $bad = 0 ]; then
	step "Done, start the game"
else
	step "Set up, but the server can't be reached on every port"
	note "Check that Diana runs, and that the firewall on the server and the one at your VPS provider let the ports in."
	exit 1
fi
