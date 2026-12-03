"""Fingerprint and copy the selected SDK worktree without writing into it."""

import hashlib
import os
import stat
import subprocess
from pathlib import Path


def git(source, *args):
    return subprocess.run(
        ["git", "-C", str(source), *args], env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"},
        stdin=subprocess.DEVNULL, capture_output=True, timeout=120,
    )


def git_value(result):
    if result.returncode:
        raise RuntimeError(result.stderr.decode(errors="replace").strip() or "Cannot read the local Git worktree")
    return result.stdout


def plain_files(source):
    # An exported source directory has no Git index. Leave transient build products behind.
    generated = {".git", ".venv", ".build", ".pytest_cache", ".ruff_cache", "__pycache__", "node_modules", "target"}
    for base, dirs, files in os.walk(source):
        root = Path(base)
        for name in dirs.copy():
            path = root / name
            if name in generated or (root == source and name in {"dist", "build"}):
                dirs.remove(name)
            elif path.is_symlink():
                dirs.remove(name)
                yield path.relative_to(source)
        for name in files:
            yield (root / name).relative_to(source)


def worktree(source):
    try:
        inside = git(source, "rev-parse", "--is-inside-work-tree")
    except FileNotFoundError:
        inside = None
    if not inside or inside.stdout.strip() != b"true":
        return {"branch": None, "commit": None, "dirty": False}, plain_files(source)

    branch = git(source, "symbolic-ref", "--quiet", "--short", "HEAD")
    revision = git(source, "rev-parse", "--verify", "--quiet", "HEAD")
    status = git_value(git(source, "status", "--porcelain=v1", "-z", "--untracked-files=normal", "--", "."))
    entries = git_value(git(source, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."))
    files = (Path(os.fsdecode(name)) for name in entries.split(b"\0") if name)
    return {
        "branch": os.fsdecode(branch.stdout).strip() if branch.returncode == 0 else None,
        "commit": revision.stdout.decode("ascii").strip() if revision.returncode == 0 else None,
        "dirty": bool(status),
    }, files


def leaf_files(source, files):
    for relative in files:
        child = source / relative
        if not child.is_symlink() and child.is_dir():
            # ls-files returns the directory itself for a Git submodule or nested worktree.
            for nested in leaf_files(child, worktree(child)[1]) if (child / ".git").exists() else plain_files(child):
                yield relative / nested
        else:
            yield relative


def snapshot(source, destination=None):
    """The fingerprint describes the exact bytes copied, including names, modes and links."""
    source = source.expanduser().resolve(strict=True)
    if not source.is_dir():
        raise ValueError("Select a local SDK directory")
    if destination and destination.resolve().is_relative_to(source):
        raise ValueError("The plugin installation directory is inside the selected SDK source")
    metadata, files = worktree(source)
    digest = hashlib.sha256()
    for relative in sorted(set(leaf_files(source, files)), key=os.fsencode):
        path = source / relative
        try:
            mode = path.lstat().st_mode
        except FileNotFoundError:
            continue  # locally deleted tracked file
        if relative.parts[0] in {".lease", ".dsh-install.json", ".venv"}:
            continue  # owned by the installed environment
        target = destination / relative if destination else None
        if target:
            target.parent.mkdir(parents=True, exist_ok=True)
        if stat.S_ISLNK(mode):
            link = os.readlink(path)
            resolved = (path.parent / link).resolve()
            if not resolved.is_relative_to(source):
                raise ValueError(f"Local SDK symlink points outside the snapshot: {relative}")
            if Path(link).is_absolute():
                link = os.path.relpath(resolved, path.parent)
            if target:
                target.symlink_to(link, target_is_directory=path.is_dir())
            kind, content = b"L", hashlib.sha256(os.fsencode(link)).digest()
        elif stat.S_ISREG(mode):
            with path.open("rb") as stream:
                if target:
                    file_digest = hashlib.sha256()
                    with target.open("xb") as output:
                        while block := stream.read(1 << 20):
                            output.write(block)
                            file_digest.update(block)
                    content = file_digest.digest()
                    target.chmod(stat.S_IMODE(mode) & 0o777)
                else:
                    content = hashlib.file_digest(stream, "sha256").digest()
            kind = b"X" if mode & 0o111 else b"F"
        else:
            raise ValueError(f"Cannot snapshot special file: {relative}")
        digest.update(kind + os.fsencode(relative.as_posix()) + b"\0" + content)
    return {"mode": "local", "repository": str(source), **metadata, "fingerprint": digest.hexdigest()}
