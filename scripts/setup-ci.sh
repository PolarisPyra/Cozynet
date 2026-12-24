#!/usr/bin/env bash
# One-time setup for GitHub Actions deploys of the monorepo. Run it on your PC.
#
#   scripts/setup-ci.sh     (or: make setup-ci)
#
# It asks once for the server's ssh name ($HOST) and saves it in this clone
# (git config cozynet.host).
#
# Needs gh (logged in), ssh access to $HOST, and a Tailscale OAuth client
# for the tag tag:ci (docs/ci-cd.md has the steps). Run scripts/setup-server.sh
# first (make setup runs both).
#
# What it does:
#   - creates the "production" environment on GitHub, limited to main
#   - makes a new ssh key for the repo (both deploy jobs share it); the public half goes into
#     ~/.ssh/authorized_keys on $HOST, usable only from tailnet addresses, and
#     the private half becomes the SSH_PRIVATE_KEY secret. Running it again
#     replaces the key (that's how you rotate it).
#   - stores the server's host key and address: SSH_KNOWN_HOSTS, SSH_HOST,
#     SSH_PORT and SSH_USER
#   - asks for TS_OAUTH_CLIENT_ID and TS_OAUTH_SECRET (Enter keeps the ones
#     already stored)
#   - copies CDN_URL and TURNSTILE_SITE_KEY from
#     frontend/.env.production.local to repo variables (they are public; they end up
#     in the browser bundle)
#   - sets DEPLOY_ENABLED=true, which turns the deploy job on.
#     gh variable set DEPLOY_ENABLED --body false turns it off again.
set -euo pipefail
[ -t 0 ] && [ -t 1 ] || { echo "Run this from a terminal: it asks for passwords." >&2; exit 1; }

cd "$(dirname "$0")/.."
. scripts/lib.sh
server_host

repo=$(gh repo view --json nameWithOwner -q .nameWithOwner)
name=${repo#*/}
name=${name,,}
comment="github-actions-$name"
cfg=$(ssh -G "$HOST")
host=$(awk '$1 == "hostname" { print $2 }' <<<"$cfg")
port=$(awk '$1 == "port" { print $2 }' <<<"$cfg")
user=$(awk '$1 == "user" { print $2 }' <<<"$cfg")
echo "Setting up deploys of $repo to $user@$host:$port"

echo "- production environment (main only)"
gh api -X PUT "repos/$repo/environments/production" --silent --input - <<<'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}'
gh api -X POST "repos/$repo/environments/production/deployment-branch-policies" --silent -f name=main -f type=branch 2>/dev/null || true

echo "- deploy key"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
ssh-keygen -q -t ed25519 -N '' -C "$comment" -f "$tmp/key"
# from=: only tailnet addresses; restrict: no port/agent/X11 forwarding, no pty.
line="from=\"100.64.0.0/10,fd7a:115c:a1e0::/48\",restrict $(cat "$tmp/key.pub")"
printf '%s\n' "$line" | ssh "$HOST" "set -e; umask 077; mkdir -p ~/.ssh; touch ~/.ssh/authorized_keys
	cp ~/.ssh/authorized_keys ~/.ssh/authorized_keys.bak
	{ grep -v -e ' $comment\$' -e ' github-actions-cozynet\$' ~/.ssh/authorized_keys || true; cat; } > ~/.ssh/authorized_keys.new
	mv ~/.ssh/authorized_keys.new ~/.ssh/authorized_keys"
gh secret set SSH_PRIVATE_KEY --env production <"$tmp/key"

echo "- host key and address"
if [ "$port" = 22 ]; then hk="$host"; else hk="[$host]:$port"; fi
known=$(ssh-keygen -F "$hk" | grep -v '^#' || true)
if [ -z "$known" ]; then
	echo "  $hk is not in your known_hosts; run 'ssh $HOST true' once first" >&2
	exit 1
fi
gh secret set SSH_KNOWN_HOSTS --env production --body "$known"
gh variable set SSH_HOST --env production --body "$host"
gh variable set SSH_PORT --env production --body "$port"
gh variable set SSH_USER --env production --body "$user"

echo "- Tailscale OAuth client (Enter keeps the stored value)"
read -rp "  TS_OAUTH_CLIENT_ID: " ts_id
read -rsp "  TS_OAUTH_SECRET: " ts_secret
echo
[ -z "$ts_id" ] || gh secret set TS_OAUTH_CLIENT_ID --env production --body "$ts_id"
[ -z "$ts_secret" ] || gh secret set TS_OAUTH_SECRET --env production --body "$ts_secret"

if [ -f frontend/.env.production.local ]; then
	echo "- build settings from frontend/.env.production.local"
	for k in CDN_URL TURNSTILE_SITE_KEY; do
		v=$(grep -m1 "^$k=" frontend/.env.production.local | cut -d= -f2- || true)
		[ -n "$v" ] && gh variable set "$k" --body "$v"
	done
fi

for h in backend/deploy/diana-release.sh frontend/deploy/cozynet-release.sh; do
	name=$(basename "$h" .sh)
	want=$(sha256sum "$h" | cut -d' ' -f1)
	have=$(ssh "$HOST" "sha256sum /usr/local/sbin/$name 2>/dev/null" | cut -d' ' -f1 || true)
	if [ "$want" != "$have" ]; then
		echo "! /usr/local/sbin/$name is missing or out of date; run scripts/setup-server.sh" >&2
	fi
done

gh variable set DEPLOY_ENABLED --body true
echo "Done. Pushes to main now deploy after the checks pass."
