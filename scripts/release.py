#!/usr/bin/env python3
"""Publishes a GitHub release with a changelog, then has announce.yml post it to Discord.

  scripts/release.py              release what's on origin/main (CI does this after each deploy)
  scripts/release.py --dry-run    print the version and changelog, publish nothing
  scripts/release.py --notes F    use the changelog in file F instead of the generated one

Versions are YY.M.N, N counting up from 0 each month. The changelog lists the commits since the
last release: each title, with the commit's description under it. Commits that touch neither the
website nor the game server go under "Behind the scenes", and a release needs at least one that does.
"""
import argparse
import datetime
import os
import re
import subprocess
import sys

REPO = "PolarisPyra/diana"
SITE, SERVER, BOTH, OTHER = "Website", "Game server", "Website and game server", "Behind the scenes"
TRAILER = re.compile(r"^(co-authored-by|signed-off-by|claude-session):|generated with \[?claude", re.I)


def run(*cmd, check=True):
    return subprocess.run(cmd, check=check, text=True, stdout=subprocess.PIPE).stdout.strip()


def area(paths):
    def ships(path, half):
        return (path.startswith(f"{half}/") and not path.endswith(".md")
                and not path.startswith((f"{half}/deploy/", f"{half}/docs/", f"{half}/scripts/")))

    site = any(ships(p, "frontend") for p in paths)
    server = any(ships(p, "backend") for p in paths)
    return BOTH if site and server else SITE if site else SERVER if server else OTHER


def details(body):
    """The paragraphs and bullets of a commit description, each unwrapped to one line."""
    items, fresh = [], True
    for line in body.splitlines():
        text = line.strip()
        if not text or TRAILER.search(text):
            fresh = True
        elif re.match(r"[-*] ", text):
            items.append(text[2:].strip())
            fresh = False
        elif fresh:
            items.append(text)
            fresh = False
        else:
            items[-1] += " " + text
    return items


def changelog(previous, version, sha):
    groups = {BOTH: [], SITE: [], SERVER: [], OTHER: []}
    for commit in run("git", "rev-list", "--no-merges", f"{previous}..{sha}").split():
        subject, _, body = run("git", "show", "-s", "--format=%s%n%b", commit).partition("\n")
        where = area(run("git", "show", "--format=", "--name-only", commit).splitlines())
        lines = [f"- {subject} ({commit[:7]})"]
        if where != OTHER:
            lines += [f"  - {d}" for d in details(body)]
        groups[where].append("\n".join(lines))
    if not (groups[BOTH] or groups[SITE] or groups[SERVER]):
        return None
    parts = [f"## {name}\n" + "\n".join(entries) for name, entries in groups.items() if entries]
    # A zero-width space keeps GitHub from notifying whoever has a name like "@types".
    return "\n\n".join(parts).replace("@", "@\u200b")


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--dry-run", action="store_true")
    args.add_argument("--notes", metavar="FILE")
    args.add_argument("--since", metavar="REF", help="where the changelog starts (needed for the first release)")
    args.add_argument("--sha", default="origin/main")
    args = args.parse_args()

    run("git", "fetch", "-q", "--tags", "origin", "main")
    sha = run("git", "rev-parse", f"{args.sha}^{{commit}}")
    tags = [t for t in run("git", "tag", "-l").split() if re.fullmatch(r"\d+\.\d+\.\d+", t)]
    tags.sort(key=lambda t: [int(n) for n in t.split(".")])
    previous = args.since or (tags[-1] if tags else None)
    if not previous:
        print("::notice::There is no release yet. Make the first one with scripts/release.py --since <commit>.")
        return
    if subprocess.run(["git", "merge-base", "--is-ancestor", sha, previous]).returncode == 0:
        print(f"::notice::{sha[:7]} is already in {previous}.")
        return

    today = datetime.datetime.now(datetime.timezone.utc)
    month = f"{today:%y}.{today.month}."
    version = month + str(max((int(t.split(".")[2]) + 1 for t in tags if t.startswith(month)), default=0))
    if args.notes:
        with open(args.notes, encoding="utf-8") as f:
            notes = f.read().strip()
    else:
        notes = changelog(previous, version, sha)
    if not notes:
        print(f"::notice::Nothing for players since {previous}, so these commits wait for the next release.")
        return
    notes += f"\n\n**Full Changelog**: https://github.com/{REPO}/compare/{previous}...{version}\n"
    if args.dry_run:
        print(f"Diana {version}\n\n{notes}")
        return

    # From a PC the tag goes over git, which may tag any commit; CI has to leave it to the API.
    if os.environ.get("GITHUB_ACTIONS") == "true":
        tag = ["--target", sha]
    else:
        run("git", "push", "-q", "origin", f"{sha}:refs/tags/{version}")
        tag = ["--verify-tag"]
    made = subprocess.run(["gh", "release", "create", version, "--repo", REPO, *tag, "--latest",
                           "--title", f"Diana {version}", "--notes-file", "-"], input=notes, text=True)
    if made.returncode:
        # GitHub doesn't let CI's token tag a commit that changes .github/workflows.
        sys.exit("::error::Everything is deployed, but the release wasn't published. "
                 "Run scripts/release.py from your PC to publish it.")
    run("gh", "workflow", "run", "announce.yml", "--repo", REPO, "--ref", "main", "-f", f"tag={version}")
    print(f"Published Diana {version}")


if __name__ == "__main__":
    main()
