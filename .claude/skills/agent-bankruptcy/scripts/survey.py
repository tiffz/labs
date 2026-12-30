#!/usr/bin/env python3
"""Say what would be left behind if the session that owns each folder were archived.

Usage: python3 survey.py <folder> [<folder> ...] [--no-fetch] [--in-use <folder> ...]

Pass every folder the idle sessions worked in, and after --in-use the folders of sessions that
stay open. Worktrees of the same repositories that nobody named are checked too and listed last.

Reads only, apart from one `git fetch` per repository so "is it on main?" is asked of
today's main. --no-fetch skips that, for a run that must change nothing. Prints one block per folder: CLEAR (nothing found) or LOOK (with reasons).
Anything it could not check is a reason to LOOK. It never reports an unknown as clear.
"""

import filecmp
import json
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

# Ignored files that a build or install recreates. Any other ignored file (a .env, a local
# database, results) is lost for good when the folder goes, so it is reported.
REBUILT = re.compile(
    r"(^|/)(node_modules|dist|build|coverage|playwright-report|test-results|blob-report|"
    r"\.vite|\.cache|\.next|\.turbo|\.venv|venv|__pycache__|\.pytest_cache|\.husky|"
    r"\.DS_Store|\.eslintcache|[^/]*\.tsbuildinfo|[^/]*\.pyc|[^/]*\.log)(/|$)"
    r"|^\.claude/settings\.local\.json$"
)
MAX_COMMITS = 15


def run(args, cwd):
    """Return (ok, text): stdout, or stderr when it failed. Drops inherited GIT_* so a hook's
    environment cannot redirect git."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env["GIT_OPTIONAL_LOCKS"] = "0"
    try:
        p = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return False, "did not run"
    return p.returncode == 0, (p.stdout if p.returncode == 0 else p.stderr).rstrip("\n")


def git(cwd, *args):
    return run(["git", *args], cwd)


def default_branch(cwd):
    ok, out = git(cwd, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
    if ok:
        return out
    for name in ("origin/main", "origin/master"):
        if git(cwd, "rev-parse", "--verify", "--quiet", name)[0]:
            return name
    return None


def merged_pr_for(cwd, sha, merged):
    """Return (checked, pr). A squash merge leaves the branch's own commits off main, so find
    the pull request that carried this commit: from the list of merged heads when it was the
    last commit of one, else by asking GitHub."""
    if sha in merged:
        return True, merged[sha]
    ok, out = run(
        ["gh", "api", f"repos/{{owner}}/{{repo}}/commits/{sha}/pulls",
         "--jq", "[.[] | {number, merged: (.merged_at != null)}]"], cwd)
    if not ok:
        # "No commit found" is GitHub's answer for a commit nobody pushed. Any other failure
        # (offline, signed out) is not an answer, and must not read as "not merged".
        return "No commit found" in out, None
    return True, next((p["number"] for p in json.loads(out or "[]") if p["merged"]), None)


def holds_own_changes(cwd, sha, parents):
    """True when a merge commit holds edits that none of its parents have, such as a resolved
    conflict. Redoes the merge and compares; a merge it cannot redo counts as holding some."""
    if len(parents) != 2:
        return True
    ok, out = git(cwd, "show", "--remerge-diff", "--format=", sha)
    return not ok or bool(out.strip())


def check_branch(cwd, ref, base, merged):
    """Return (reasons, note) for one branch: commits that no merged pull request carried."""
    ok, out = git(cwd, "log", "--format=%H%x09%P%x09%s", f"{base}..{ref}", "--")
    if not ok:
        return [f"could not compare {ref} with {base}"], None
    commits = []
    for line in out.splitlines():
        sha, parents, subject = line.split("\t", 2)
        parents = parents.split()
        # A clean merge adds nothing: the commits it brought in are listed themselves.
        if len(parents) < 2 or holds_own_changes(cwd, sha, parents):
            commits.append((sha, subject))
    if not commits:
        return [], None
    left = []
    for sha, subject in commits[:MAX_COMMITS]:
        checked, pr = merged_pr_for(cwd, sha, merged)
        if pr:
            if left:
                return [f"{ref}: {len(left)} commit(s) made after PR {pr} merged: " + "; ".join(left)], None
            return [], str(pr)
        if not checked:
            return [f"{ref}: could not ask GitHub whether {sha[:8]} was merged"], None
        left.append(f"{sha[:8]} {subject}")
    ok, remotes = git(cwd, "branch", "-r", "--contains", commits[0][0])
    where = "could not tell if pushed" if not ok else "pushed" if remotes else "only on this computer"
    return [f"{ref}: {len(commits)} commit(s) in no merged PR, {where}: " + "; ".join(left[:4])], None


def branches_used(cwd, current):
    """Every branch this folder has had checked out (a session often opens several), or None
    when the folder's history of checkouts cannot be read."""
    names = {current} if current else set()
    ok, out = git(cwd, "log", "-g", "--format=%gs", "HEAD", "--")
    if not ok:
        return None
    for line in out.splitlines():
        m = re.match(r"checkout: moving from (\S+) to (\S+)$", line)
        if m:
            names.update(m.groups())
    return sorted(n for n in names if git(cwd, "show-ref", "--verify", "--quiet", f"refs/heads/{n}")[0])


def irreplaceable(folder, ignored):
    """Ignored files that neither a build nor the repository's main checkout can give back."""
    ok, out = git(folder, "worktree", "list", "--porcelain")
    home = out.splitlines()[0].split(" ", 1)[1] if ok and out else None
    left = []
    for path in ignored:
        if REBUILT.search(path):
            continue
        mine, theirs = os.path.join(folder, path), os.path.join(home or "", path)
        if home and home != folder and os.path.isfile(mine) and os.path.isfile(theirs):
            if filecmp.cmp(mine, theirs, shallow=False):
                continue
        left.append(path)
    return left


def survey(folder, asked):
    if not os.path.isdir(folder):
        return "LOOK", ["folder is gone, so its branch was not checked"], []
    open_prs, merged = asked or (None, {})
    # A worktree that lost its .git file sits inside its parent checkout, and git would then
    # answer for the parent. Only trust answers when this folder is itself a checkout.
    ok, top = git(folder, "rev-parse", "--show-toplevel")
    if not ok or os.path.realpath(top) != os.path.realpath(folder):
        found = []
        for root, dirs, files in os.walk(folder):
            dirs[:] = [d for d in dirs if not REBUILT.search(d)]
            found += [os.path.relpath(os.path.join(root, f), folder) for f in files]
        found = [f for f in found if not REBUILT.search(f)]
        if not found:
            return "LOOK", ["not a checkout any more (nothing in it to lose): the work was in another folder"], []
        return "LOOK", [f"not a checkout, holds {len(found)} file(s): " + ", ".join(found[:6])], []

    reasons, notes = [], []
    ok, out = git(folder, "status", "--porcelain", "--ignored")
    if not ok:
        reasons.append("git status failed")
        out = ""
    changed = [x for x in out.splitlines() if not x.startswith("!!")]
    kept = [x[3:].strip('"') for x in out.splitlines() if x.startswith("!!")]
    kept = irreplaceable(folder, kept)
    if changed:
        reasons.append(f"{len(changed)} uncommitted file(s): " + ", ".join(x.strip() for x in changed[:6]))
    if kept:
        reasons.append("ignored files a cleanup would delete for good: " + ", ".join(kept[:6]))

    ok, current = git(folder, "branch", "--show-current")
    if not ok:
        return "LOOK", [*reasons, "could not read the current branch"], notes
    notes.append(f"on {current or 'no branch'}")
    base = default_branch(folder)
    if not base:
        reasons.append("no main branch on a remote to compare with")
        return "LOOK", reasons, notes
    used = branches_used(folder, current)
    if used is None:
        reasons.append("could not list the branches this folder has used")
        used = [current] if current else []
    shipped = []
    for ref in used if current else [*used, "HEAD"]:
        why, note = check_branch(folder, ref, base, merged)
        reasons += why
        if note:
            shipped.append(note)
        for p in open_prs or []:
            if p["headRefName"] == ref:
                draft = "draft, " if p["isDraft"] else ""
                reasons.append(f"PR {p['number']} from {ref} is open ({draft}{p['mergeStateStatus'].lower()})")
    if open_prs is None:
        reasons.append("could not ask GitHub for open pull requests")
    if shipped:
        notes.append(f"{len(shipped)} branch(es) shipped: PR " + ", ".join(shipped))
    return ("LOOK" if reasons else "CLEAR"), reasons, notes


def ask_repos(folders, fetch=True):
    """Fetch, and list pull requests, once per repository. Map each folder to (open ones, or
    None when GitHub did not answer; last commit of each merged one -> its number)."""
    by_repo, answer = {}, {}
    for f in folders:
        ok, common = git(f, "rev-parse", "--path-format=absolute", "--git-common-dir")
        if os.path.isdir(f) and ok:
            by_repo.setdefault(common, []).append(f)
    for members in by_repo.values():
        if not fetch:
            print(f"note: did not fetch for {members[0]}; \"on main\" is as of its last fetch\n")
        elif not git(members[0], "fetch", "--quiet", "origin")[0]:
            print(f"warning: could not fetch for {members[0]}; \"on main\" may be out of date\n")
        # Worktrees share one stash, so report it per repository, not per folder.
        ok, stashes = git(members[0], "stash", "list", "--format=%gs")
        if not ok or stashes:
            what = f"{len(stashes.splitlines())} stash(es)" if ok else "could not list stashes"
            print(f"LOOK  {members[0]} (shared by all its worktrees)\n    - {what}: {stashes[:300]}\n")
        ok, out = run(["gh", "pr", "list", "--state", "open", "--limit", "200", "--json",
                       "number,headRefName,isDraft,mergeStateStatus"], members[0])
        got, heads = run(["gh", "pr", "list", "--state", "merged", "--limit", "1000", "--json",
                          "number,headRefOid"], members[0])
        merged = {p["headRefOid"]: p["number"] for p in json.loads(heads)} if got else {}
        for f in members:
            answer[f] = (json.loads(out) if ok else None, merged)
    return answer


def show(folder, result, brief=False):
    verdict, reasons, notes = result
    print(f"{verdict}  {folder}")
    for r in reasons:
        print(f"    - {r[:140]}…" if brief and len(r) > 140 else f"    - {r}")
    if notes and not brief:
        print(f"    ({'; '.join(notes)})")


def unnamed(folders, named):
    """Worktrees of these repositories that no session was named for."""
    found = {}
    for f in folders:
        ok, out = git(f, "worktree", "list", "--porcelain")
        for line in out.splitlines() if ok and os.path.isdir(f) else []:
            if line.startswith("worktree ") and os.path.realpath(line[9:]) not in named:
                found[line[9:]] = f
    return found


def main():
    fetch = "--no-fetch" not in sys.argv
    args = [a if a == "--in-use" else os.path.abspath(os.path.expanduser(a))
            for a in sys.argv[1:] if a != "--no-fetch"]
    cut = args.index("--in-use") if "--in-use" in args else len(args)
    folders, in_use = list(dict.fromkeys(args[:cut])), args[cut + 1:]
    if not folders:
        sys.exit(__doc__)
    open_prs = ask_repos(folders, fetch)
    others = unnamed(folders, {os.path.realpath(f) for f in folders + in_use})
    with ThreadPoolExecutor(max_workers=6) as pool:
        for folder, result in zip(folders, pool.map(lambda f: survey(f, open_prs.get(f)), folders)):
            show(folder, result)
        if others:
            print("\nNamed by no session you passed (yours to report, not to clean):")
            for folder, result in zip(others, pool.map(lambda f: survey(f, open_prs.get(others[f])), others)):
                show(folder, result, brief=True)


if __name__ == "__main__":
    main()
