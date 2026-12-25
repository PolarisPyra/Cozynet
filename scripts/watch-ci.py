#!/usr/bin/env python3
"""Triggers and/or watches a GitHub Actions CI run with a live terminal progress bar.

Examples:
  scripts/watch-ci.py --dispatch --target both --action deploy
  scripts/watch-ci.py                  # watch the most recent ci.yml run
  scripts/watch-ci.py 51834521026      # watch a specific run ID
"""
import argparse
import datetime
import json
import os
import re
import shutil
import subprocess
import sys
import time

WORKFLOW = "ci.yml"
POLL_INTERVAL = 2.0
SPINNER = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"

# Approximate step counts for jobs that have not been scheduled yet,
# so the overall percentage advances smoothly without jumping backward.
DEFAULT_JOB_STEPS = {
    "changes": 4,
    "backend-check": 12,
    "frontend-check": 18,
    "deploy-backend": 9,
    "deploy-frontend": 9,
    "release": 4,
}


def expected_jobs(target: str | None, action: str | None) -> list[str]:
    if not target or not action:
        return []
    jobs = ["changes"]
    want_b = target in ("both", "backend")
    want_f = target in ("both", "frontend")
    if action == "deploy":
        if want_b:
            jobs.append("backend-check")
        if want_f:
            jobs.append("frontend-check")
    if want_b:
        jobs.append("deploy-backend")
    if want_f:
        jobs.append("deploy-frontend")
    return jobs


def run_gh(*args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["gh", *args],
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=check,
    )


def parse_iso(ts: str | None) -> float | None:
    if not ts:
        return None
    try:
        return datetime.datetime.fromisoformat(ts.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def fmt_duration(seconds: float) -> str:
    total = max(0, int(seconds))
    m, s = divmod(total, 60)
    if m >= 60:
        h, m = divmod(m, 60)
        return f"{h}h{m:02d}m{s:02d}s"
    if m > 0:
        return f"{m}m{s:02d}s"
    return f"{s}s"


def dispatch_workflow(ref: str, target: str, action: str) -> str:
    before_ids: set[str] = set()
    res_before = run_gh("run", "list", "--workflow", WORKFLOW, "--limit", "5", "--json", "databaseId", check=False)
    if res_before.returncode == 0 and res_before.stdout.strip():
        try:
            before_ids = {str(r["databaseId"]) for r in json.loads(res_before.stdout)}
        except json.JSONDecodeError:
            pass

    proc = run_gh(
        "workflow",
        "run",
        WORKFLOW,
        "--ref",
        ref,
        "-f",
        f"target={target}",
        "-f",
        f"action={action}",
        check=False,
    )
    if proc.returncode != 0:
        sys.stderr.write(proc.stderr or proc.stdout or "Failed to dispatch workflow\n")
        sys.exit(proc.returncode or 1)

    combined = f"{proc.stdout}\n{proc.stderr}"
    match = re.search(r"/actions/runs/(\d+)", combined)
    if match:
        return match.group(1)

    # Fallback for older gh versions that don't print the run URL
    deadline = time.monotonic() + 20.0
    while time.monotonic() < deadline:
        res = run_gh(
            "run",
            "list",
            "--workflow",
            WORKFLOW,
            "--event",
            "workflow_dispatch",
            "--limit",
            "5",
            "--json",
            "databaseId,createdAt",
            check=False,
        )
        if res.returncode == 0 and res.stdout.strip():
            try:
                runs = json.loads(res.stdout)
                for r in runs:
                    rid = str(r["databaseId"])
                    if rid not in before_ids:
                        return rid
            except json.JSONDecodeError:
                pass
        time.sleep(1.5)

    sys.stderr.write("Workflow dispatched, but could not determine the new run ID.\n")
    sys.exit(1)


def latest_run_id() -> str:
    res = run_gh("run", "list", "--workflow", WORKFLOW, "--limit", "1", "--json", "databaseId", check=False)
    if res.returncode != 0 or not res.stdout.strip():
        sys.stderr.write(res.stderr or "Could not find any CI runs.\n")
        sys.exit(1)
    runs = json.loads(res.stdout)
    if not runs:
        sys.stderr.write("No CI runs found.\n")
        sys.exit(1)
    return str(runs[0]["databaseId"])


def fetch_run(run_id: str) -> dict:
    res = run_gh(
        "run",
        "view",
        run_id,
        "--json",
        "databaseId,status,conclusion,url,displayTitle,createdAt,updatedAt,jobs",
        check=False,
    )
    if res.returncode != 0:
        raise RuntimeError((res.stderr or res.stdout).strip() or f"gh run view {run_id} failed")
    return json.loads(res.stdout)


def job_progress(job: dict | None, name: str) -> tuple[int, int, str]:
    """Returns (done_steps, total_steps, detail_text)."""
    default_total = DEFAULT_JOB_STEPS.get(name, 8)
    if job is None:
        return 0, default_total, "waiting"

    status = job.get("status") or ""
    conclusion = job.get("conclusion") or ""
    steps = job.get("steps") or []

    if status == "completed":
        if conclusion == "skipped":
            return 0, 0, "skipped"
        started = parse_iso(job.get("startedAt"))
        completed = parse_iso(job.get("completedAt"))
        dur = fmt_duration(completed - started) if started and completed else "done"
        total = max(len(steps), default_total)
        if conclusion == "success":
            return total, total, dur
        failed_step = next((s.get("name") for s in steps if s.get("conclusion") == "failure"), None)
        detail = f"failed at {failed_step}" if failed_step else (conclusion or "failed")
        return total, total, detail

    if not steps:
        return 0, default_total, status.replace("_", " ") or "queued"

    completed_steps = sum(1 for s in steps if s.get("status") == "completed")
    total_steps = max(len(steps), default_total)
    active = next((s.get("name") for s in steps if s.get("status") == "in_progress"), None)
    if active:
        return completed_steps, total_steps, f"{active} ({completed_steps}/{len(steps)})"
    return completed_steps, total_steps, f"{status.replace('_', ' ')} ({completed_steps}/{len(steps)})"


def colorize(text: str, code: str, use_color: bool) -> str:
    return f"\033[{code}m{text}\033[0m" if use_color else text


def render(
    data: dict,
    expected: list[str],
    header_label: str,
    start_ts: float,
    tick: int,
    use_color: bool,
) -> list[str]:
    jobs_by_name = {j["name"]: j for j in (data.get("jobs") or [])}
    ordered_names: list[str] = []
    for name in expected:
        ordered_names.append(name)
    for j in data.get("jobs") or []:
        if j["name"] not in ordered_names:
            ordered_names.append(j["name"])

    total_done = 0
    total_steps = 0
    job_lines: list[str] = []

    for name in ordered_names:
        job = jobs_by_name.get(name)
        done, total, detail = job_progress(job, name)
        # Skip jobs explicitly marked skipped from denominator and display cleanly
        if job and job.get("status") == "completed" and job.get("conclusion") == "skipped":
            continue
        total_done += done
        total_steps += total

        status = (job or {}).get("status", "waiting")
        conclusion = (job or {}).get("conclusion", "")
        if status == "completed":
            if conclusion == "success":
                icon = colorize("✓", "32;1", use_color)
            elif conclusion == "cancelled":
                icon = colorize("⊘", "33;1", use_color)
            else:
                icon = colorize("✗", "31;1", use_color)
        elif status == "in_progress":
            icon = colorize(SPINNER[tick % len(SPINNER)], "36;1", use_color)
        else:
            icon = colorize("○", "90", use_color)

        job_lines.append(f"  {icon} {name:<17} {detail}")

    run_status = data.get("status") or ""
    run_conclusion = data.get("conclusion") or ""
    if run_status == "completed":
        pct = 100
    elif total_steps > 0:
        pct = min(99, int((total_done / total_steps) * 100))
    else:
        pct = 0

    created = parse_iso(data.get("createdAt"))
    end_ts = parse_iso(data.get("updatedAt")) if run_status == "completed" else time.time()
    elapsed = fmt_duration((end_ts or time.time()) - (created or start_ts))

    cols = shutil.get_terminal_size((80, 24)).columns
    bar_width = max(16, min(36, cols - 34))
    filled = int(round(bar_width * pct / 100))
    bar_raw = "█" * filled + "░" * (bar_width - filled)
    if run_status == "completed":
        bar_color = "32" if run_conclusion == "success" else "31"
    else:
        bar_color = "36"
    bar = colorize(bar_raw, bar_color, use_color)

    title = colorize(header_label, "1", use_color)
    run_id = data.get("databaseId", "")
    lines = [
        f"{title}  run {run_id}  {elapsed}",
        f"[{bar}] {pct:3d}%  ({total_done}/{total_steps} steps)",
        *job_lines,
    ]
    return lines


def main() -> None:
    parser = argparse.ArgumentParser(description="Dispatch and watch Diana CI with a live progress bar.")
    parser.add_argument("run_id", nargs="?", help="Existing GitHub Actions run ID to watch")
    parser.add_argument("--dispatch", action="store_true", help="Trigger workflow_dispatch before watching")
    parser.add_argument("--ref", default="main", help="Git ref for workflow_dispatch (default: main)")
    parser.add_argument("--target", choices=["both", "backend", "frontend"], default="both")
    parser.add_argument("--action", choices=["deploy", "rollback", "status"], default="deploy")
    args = parser.parse_args()

    is_tty = sys.stdout.isatty() and os.environ.get("TERM", "") != "dumb"
    use_color = is_tty and not os.environ.get("NO_COLOR")

    if args.dispatch:
        run_id = dispatch_workflow(args.ref, args.target, args.action)
        expected = expected_jobs(args.target, args.action)
        header_label = f"CI {args.action} ({args.target})"
    else:
        run_id = args.run_id or latest_run_id()
        expected = []
        header_label = "CI watch"

    start_ts = time.time()
    prev_lines = 0
    tick = 0
    last_plain = ""
    data: dict = {}

    try:
        while True:
            try:
                data = fetch_run(run_id)
            except RuntimeError as exc:
                if tick == 0:
                    time.sleep(1.5)
                    tick += 1
                    continue
                sys.stderr.write(f"\n{exc}\n")
                sys.exit(1)

            lines = render(data, expected, header_label, start_ts, tick, use_color)
            if is_tty:
                if prev_lines > 0:
                    sys.stdout.write(f"\033[{prev_lines}F")
                for line in lines:
                    sys.stdout.write(f"\033[2K{line}\n")
                if prev_lines > len(lines):
                    for _ in range(prev_lines - len(lines)):
                        sys.stdout.write("\033[2K\n")
                    sys.stdout.write(f"\033[{prev_lines - len(lines)}F")
                sys.stdout.flush()
                prev_lines = len(lines)
            else:
                summary = lines[1]
                if summary != last_plain or data.get("status") == "completed":
                    print("\n".join(lines), flush=True)
                    last_plain = summary

            if data.get("status") == "completed":
                break

            tick += 1
            time.sleep(POLL_INTERVAL)
    except KeyboardInterrupt:
        print(f"\nStopped watching run {run_id} (it continues running on GitHub Actions).")
        sys.exit(130)

    url = data.get("url") or f"https://github.com/PolarisPyra/Cozynet/actions/runs/{run_id}"
    conclusion = data.get("conclusion") or "unknown"
    if conclusion == "success":
        print(colorize(f"\nDone: {url}", "32;1", use_color))
        sys.exit(0)

    print(colorize(f"\nFailed ({conclusion}): {url}", "31;1", use_color))
    failed_log = run_gh("run", "view", run_id, "--log-failed", check=False)
    if failed_log.returncode == 0 and failed_log.stdout.strip():
        tail = failed_log.stdout.strip().splitlines()[-30:]
        print("\nLast failed log lines:")
        print("\n".join(tail))
    sys.exit(1)


if __name__ == "__main__":
    main()
