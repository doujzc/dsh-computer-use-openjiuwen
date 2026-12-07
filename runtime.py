"""Sync and run immutable local SDK checkouts for the DSH plugin."""

import errno
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import tomllib
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlsplit

# DSH invokes this standalone script with -I; only import helpers from this plugin.
if sys.flags.isolated:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import runtime_artifact
from runtime_sources import snapshot

if os.name == "nt":
    import msvcrt
else:
    import fcntl


def venv_command(checkout, name):
    if os.name == "nt":
        return checkout / ".venv" / "Scripts" / (name + ".exe")
    return checkout / ".venv" / "bin" / name


def atomic_json(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as file:
        json.dump(data, file)
        name = file.name
    try:
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def read_json(path, default=None):
    try:
        return json.loads(path.read_text())
    except FileNotFoundError:
        return default


def source_settings(repository, branch):
    if not (repository and branch) or any(ord(c) < 32 for c in repository + branch):
        raise ValueError("Enter a Git repository and branch")
    url = urlsplit(repository)
    https = url.scheme == "https" and url.hostname and url.username is None and url.password is None
    ssh = url.scheme == "ssh" and url.hostname and url.password is None
    scp = re.fullmatch(r"[\w.-]+@[\w.-]+:[\w./~-]+", repository)
    if not Path(repository).is_absolute() and (not (https or ssh or scp) or url.query or url.fragment):
        raise ValueError("Use an HTTPS or SSH Git URL or an absolute local repository path")
    if branch.startswith("-") or subprocess.run(["git", "check-ref-format", "refs/heads/" + branch]).returncode:
        raise ValueError("Invalid Git branch")
    return {"repository": repository, "branch": branch}


def branch_tip(settings, log=None, *, timeout=30):
    ref = "refs/heads/" + settings["branch"]
    if log is not None:
        log.write("$ git ls-remote\n")
    result = subprocess.run(
        ["git", "ls-remote", "--heads", "--", settings["repository"], ref],
        stdin=subprocess.DEVNULL, capture_output=True, encoding="utf-8", errors="replace", timeout=timeout,
    )
    if log is not None:
        log.write(result.stderr)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or f"git ls-remote exited with status {result.returncode}")
    for line in result.stdout.splitlines():
        commit, _, found = line.partition("\t")
        if found == ref and re.fullmatch(r"[0-9a-f]{40}(?:[0-9a-f]{24})?", commit):
            return commit
    raise RuntimeError(f"Branch {settings['branch']!r} was not found in {settings['repository']}")


def check(repository, branch):
    return branch_tip(source_settings(repository, branch))


def progress(phase, *details):
    print(phase, *details, flush=True)


def lock_sync(file, *, wait=0):
    deadline = time.monotonic() + wait
    while True:
        try:
            if os.name == "nt":
                file.seek(0)
                msvcrt.locking(file.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                fcntl.flock(file, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return
        except OSError as error:
            if error.errno not in (errno.EACCES, errno.EAGAIN):
                raise
            if time.monotonic() >= deadline:
                raise RuntimeError("Another DSH process is already syncing this runtime") from None
            time.sleep(0.25)


@contextmanager
def hold_checkout(checkout):
    # Windows readers can share this handle, but the CRT open denies deletion.
    # On macOS the shared lock follows exec into the SDK server or permission tool.
    with (checkout / ".lease").open("rb") as lease:
        if os.name != "nt":
            fcntl.flock(lease, fcntl.LOCK_SH)
            os.set_inheritable(lease.fileno(), True)
        yield


def create_checkout(releases):
    # This directory survives the build. On Windows it must inherit the DSH
    # profile ACL so the signed-in user can run code built by an elevated host.
    while True:
        checkout = releases / ("build-" + secrets.token_hex(6))
        try:
            checkout.mkdir(mode=0o777 if os.name == "nt" else 0o700)
            return checkout
        except FileExistsError:
            continue


def remove_checkout(directory):
    if os.name != "nt":
        shutil.rmtree(directory)
        return

    def remove_readonly(function, path, error):
        # Git stores read-only objects and packfiles on Windows.
        if function in (os.unlink, os.rmdir) and isinstance(error, PermissionError):
            if os.stat(path, follow_symlinks=False).st_file_attributes & stat.FILE_ATTRIBUTE_READONLY:
                os.chmod(path, stat.S_IWRITE)
                function(path)
                return
        raise error

    shutil.rmtree(directory, onexc=remove_readonly)


def prune(releases, keep):
    for directory in releases.iterdir():
        if directory.name in keep or not directory.name.startswith("build-"):
            continue
        try:
            if os.name == "nt":
                # A live reader prevents unlink. After unlink, new readers cannot
                # enter and even a partially removed directory can be pruned again.
                (directory / ".lease").unlink(missing_ok=True)
                remove_checkout(directory)
            else:
                with (directory / ".lease").open("rb") as lease:
                    fcntl.flock(lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    remove_checkout(directory)
        except OSError:
            # A running MCP server can still be using this checkout.
            continue


def run_logged(log, args, *, cwd=None, capture=False, timeout=180):
    log.write(f"$ {args[0]} {args[1] if len(args) > 1 else ''}\n")
    log.flush()
    result = subprocess.run(args, cwd=cwd, stdin=subprocess.DEVNULL,
                            stdout=subprocess.PIPE if capture else log, stderr=log,
                            encoding="utf-8", errors="replace", timeout=timeout)
    if result.returncode:
        raise RuntimeError(f"{Path(args[0]).name} exited with status {result.returncode}. See sync.log for details.")
    return result.stdout.strip() if capture else None


def verify(directory, log):
    output = run_logged(log, [str(venv_command(directory, "python")), "-I", str(Path(__file__).with_name("probe.py"))],
                        cwd=directory, capture=True, timeout=75)
    result = json.loads(output)
    if not isinstance(result, dict) or not all(key in result for key in ("tools", "driver", "capabilities")):
        raise ValueError("The installed SDK returned an incomplete verification result")
    return result


def build_source(checkout, log):
    project = checkout / "pyproject.toml"
    if project.is_file():
        with project.open("rb") as file:
            groups = tomllib.load(file).get("project", {}).get("optional-dependencies", {})
    else:
        groups = {}
    extras = [arg for name in ("decisions", "compile") if name in groups for arg in ("--extra", name)]
    progress("install")
    run_logged(log, ["uv", "sync", "--no-dev", "--extra", "mcp", *extras, "--python", "3.12"],
               cwd=checkout, timeout=900)
    progress("build", log.tell())
    run_logged(log, [str(venv_command(checkout, "computer-use-build"))], cwd=checkout, timeout=1800)


def from_git(settings, checkout, log):
    repository = settings["repository"]
    ref = "refs/heads/" + settings["branch"]
    run_logged(log, ["git", "init", "--quiet", str(checkout)])
    run_logged(log, ["git", "fetch", "--quiet", "--depth=1", "--no-tags", "--", repository, ref], cwd=checkout)
    run_logged(log, ["git", "checkout", "--quiet", "--detach", "FETCH_HEAD"], cwd=checkout)
    # A branch can advance after ls-remote. Record the code actually built.
    commit = run_logged(log, ["git", "rev-parse", "HEAD"], cwd=checkout, capture=True)
    return {**settings, "commit": commit, "fingerprint": commit}


def same_install(record, identity):
    # Releases from the development plugin only recorded repository/branch/commit.
    return (record.get("mode", "git") == identity["mode"] and record.get("repository") == identity["repository"]
            and record.get("commit") == identity["commit"]
            and record.get("fingerprint", record.get("commit")) == identity["fingerprint"])


def activate(root, checkout, identity, verified):
    record = {**identity, **verified, "directory": checkout.name}
    atomic_json(checkout / ".dsh-install.json", record)
    atomic_json(root / "active.json", record)


def installed_builtin(releases, identity):
    # Keep the last pinned payload available for Restore after any number of source builds.
    for directory in releases.glob("build-*"):
        try:
            record = read_json(directory / ".dsh-install.json", {})
        except (OSError, ValueError):
            continue
        if record.get("mode") == "builtin" and (identity is None or same_install(record, identity)):
            yield directory


def select_install(root, mode, repository, branch, log):
    if mode == "builtin":
        return runtime_artifact.release()
    if mode == "local":
        source = Path(repository).expanduser().resolve(strict=True)
        identity = snapshot(source)
        atomic_json(root / "settings.json", {"mode": "local", "repository": str(source), "path": str(source)})
        return identity, None
    if mode != "git":
        raise ValueError(f"Unknown install mode: {mode}")
    settings = source_settings(repository, branch)
    atomic_json(root / "settings.json", {"mode": "git", **settings})
    commit = branch_tip(settings, log, timeout=180)
    return {**settings, "mode": mode, "commit": commit, "fingerprint": commit, "dirty": False}, None


def build_install(checkout, identity, url, log):
    if identity["mode"] == "builtin":
        requirements = runtime_artifact.fetch(checkout, identity, url)
        progress("install")
        runtime_artifact.install(
            checkout, str(venv_command(checkout, "python")), requirements,
            lambda args, **options: run_logged(log, args, cwd=checkout, **options),
        )
    else:
        if identity["mode"] == "git":
            identity = from_git(identity, checkout, log)
        elif snapshot(Path(identity["repository"]), checkout) != identity:
            raise RuntimeError("The local SDK changed while being copied. Run the install again.")
        build_source(checkout, log)
    return identity


def reuse_install(root, releases, active, identity, log):
    previous = releases / active["directory"] if active.get("directory") else None
    candidates = [previous] if previous and same_install(active, identity) else []
    if identity["mode"] == "builtin":
        candidates.extend(path for path in installed_builtin(releases, identity) if path != previous)
    for candidate in candidates:
        progress("verifyCurrent")
        try:
            verified = verify(candidate, log)
        except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
            log.write(f"Rebuilding incomplete installation: {error}\n")
        else:
            activate(root, candidate, identity, verified)
            progress("current" if candidate == previous else "updated")
            return True
    return False


def install_runtime(root, mode, repository=None, branch=None):
    root = root.expanduser().resolve()
    releases = root / "releases"
    releases.mkdir(exist_ok=True, parents=True)
    first_use = mode == "ensure"
    progress("check")
    with (root / "sync.lock").open("a+b") as lock:
        lock_sync(lock, wait=20 * 60 if first_use else 0)
        active = read_json(root / "active.json", {})
        selected = None
        if first_use:
            directory = active.get("directory")
            mode = active.get("mode", "git") if directory else "builtin"
            if mode == "builtin":
                selected = runtime_artifact.release()
            current = directory and venv_command(releases / directory, "python").is_file()
            if current and (selected is None or same_install(active, selected[0])):
                progress("current")
                return
            repository, branch = active.get("repository"), active.get("branch")
        with (root / "sync.log").open("w", encoding="utf-8") as log:
            identity, url = selected or select_install(root, mode, repository, branch, log)
            if reuse_install(root, releases, active, identity, log):
                return
            # Venv launchers and editable installs embed the final absolute path.
            progress("fetch")
            checkout = create_checkout(releases)
            try:
                (checkout / ".lease").touch()
                identity = build_install(checkout, identity, url, log)
                progress("verify")
                activate(root, checkout, identity, verify(checkout, log))
            except BaseException as error:
                log.write(str(error) + "\n")
                try:
                    remove_checkout(checkout)
                except OSError as cleanup:
                    error.add_note(f"Could not remove incomplete checkout: {cleanup}")
                raise
        keep = {checkout.name, active.get("directory")}
        if mode != "builtin":
            cached = max(installed_builtin(releases, None), key=lambda p: p.stat().st_mtime, default=None)
            if cached:
                keep.add(cached.name)
        prune(releases, keep)
        progress("updated")


def sync(root, repository, branch):
    install_runtime(root, "git", repository, branch)


def select_macos_driver(checkout, configured):
    # Source SDKs with parent mode resolve their own standalone product. Earlier
    # revisions package the same SwiftPM release executable into an app for Launch Services.
    bundled = configured.match("*.app/Contents/MacOS/*")
    selected = checkout / "os_adapter/macos/.build/release" / configured.name if bundled else configured
    if not selected.is_file() or not os.access(selected, os.X_OK):
        raise RuntimeError(f"Standalone macOS driver missing. Sync and update the SDK: {selected}")
    return selected, bundled


def launch(checkout, operation):
    with hold_checkout(checkout):
        os.chdir(checkout)
        from computer_use.paths import native_driver

        configured = Path(native_driver()["command"])
        needs_adapter = False
        if os.name != "nt":
            driver, needs_adapter = select_macos_driver(checkout, configured)
            if operation == "permissions":
                os.execv(driver, [str(driver), "--check-permissions"])
            if needs_adapter:
                os.environ["DSH_COMPUTER_USE_DRIVER"] = str(driver)
        elif operation == "permissions":
            return subprocess.call([str(configured), "--check-permissions"])
        if needs_adapter or os.environ.get("DSH_COMPUTER_USE_MONITOR"):
            adapter = str(Path(__file__).resolve().parent / "sdk_worker")
            os.environ["PYTHONPATH"] = os.pathsep.join(filter(None, [adapter, os.environ.get("PYTHONPATH")]))
        if os.name == "nt":
            # Windows exec starts a different process. Run the SDK entry point
            # in this interpreter so the stdio server owns its checkout lease.
            from importlib.metadata import entry_points
            sys.argv = ["computer-use-mcp"]
            return entry_points(group="console_scripts")["computer-use-mcp"].load()()

        program = venv_command(checkout, "computer-use-mcp")
        if program.is_file():
            os.execv(program, [str(program)])
        # Prebuilt installs expose the same SDK entry point from their verified distribution.
        from importlib.metadata import entry_points
        sys.argv = ["computer-use-mcp"]
        return entry_points(group="console_scripts")["computer-use-mcp"].load()()


if __name__ == "__main__":
    try:
        if sys.platform == "darwin":
            os.environ["COMPUTER_USE_MACOS_DRIVER"] = "parent"
        if sys.argv[1] in ("serve", "permissions"):
            sys.exit(launch(Path(sys.argv[2]).resolve(), sys.argv[1]))
        elif sys.argv[1] == "check":
            print(check(sys.argv[2], sys.argv[3]))
        elif sys.argv[1] == "local-check":
            print(json.dumps(snapshot(Path(sys.argv[2]))))
        elif sys.argv[1] in ("ensure", "builtin", "local", "sync"):
            os.environ.pop("VIRTUAL_ENV", None)
            os.environ["UV_PROJECT_ENVIRONMENT"] = ".venv"
            mode = "git" if sys.argv[1] == "sync" else sys.argv[1]
            install_runtime(Path(sys.argv[2]), mode, *sys.argv[3:])
        else:
            raise ValueError("Expected ensure, builtin, sync, local, check, local-check, serve or permissions")
    except (OSError, ValueError, RuntimeError, subprocess.TimeoutExpired) as error:
        sys.exit(str(error))
