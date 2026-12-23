#!/usr/bin/env python3
"""Publishes a GitHub release with a changelog, then has announce.yml post it to Discord.

  scripts/release.py              release what's on origin/main (CI does this after each deploy)
  scripts/release.py --dry-run    print the version and changelog, publish nothing
  scripts/release.py --notes F    use the changelog in file F instead of the generated one

Versions are YY.M.N, N counting up from 0 each month. The notes look like Patchwork's: "What's
Changed", then one line per commit since the last release, its Conventional Commits title
("fix(ui): ...", checked by .githooks/commit-msg) with its author and link. A release needs at least
one commit that changes the website or the game server; until then, commits wait for the next one.
"""
import argparse
import datetime
import os
import re
import subprocess
import sys

REPO = "PolarisPyra/diana"


def run(*cmd, check=True):
    return subprocess.run(cmd, check=check, text=True, stdout=subprocess.PIPE).stdout.strip()


def ships(paths):
    """Whether a commit changes the website or the game server, not just docs, CI or deploy scripts."""
    return any(p.startswith(f"{half}/") and not p.endswith(".md")
               and not p.startswith((f"{half}/deploy/", f"{half}/docs/", f"{half}/scripts/"))
               for p in paths for half in ("frontend", "backend"))


def author(commit):
    """The GitHub login of a commit's author, as GitHub's generated notes give it."""
    login = run("gh", "api", f"repos/{REPO}/commits/{commit}", "--jq", ".author.login // empty", check=False)
    return f" by @{login}" if login else ""


def changelog(previous, sha):
    """Patchwork's format: GitHub's generated notes, with commits where Patchwork has pull requests."""
    commits = run("git", "rev-list", "--reverse", "--no-merges", f"{previous}..{sha}").split()
    if not any(ships(run("git", "show", "--format=", "--name-only", c).splitlines()) for c in commits):
        return None
    lines = []
    for commit in commits:
        subject = run("git", "show", "-s", "--format=%s", commit).replace(" [skip ci]", "")
        url = f"https://github.com/{REPO}/commit/{commit}"
        lines.append(f"* {subject}{author(commit)} in {url}")
    return "## What's Changed\n" + "\n".join(lines)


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
        notes = changelog(previous, sha)
    if not notes:
        print(f"::notice::Nothing for players since {previous}, so these commits wait for the next release.")
        return
    notes += f"\n\n\n**Full Changelog**: https://github.com/{REPO}/compare/{previous}...{version}\n"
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
