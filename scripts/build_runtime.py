"""Build the pinned DSH SDK payload on its target OS, using upstream's build tools."""

import argparse
import hashlib
import json
import os
import platform
import runpy
import shutil
import stat
import subprocess
import sys
import tempfile
import tomllib
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ENGINE = Path("computer_use/interaction/read/accessibility")
MAC_DRIVER = Path("os_adapter/macos/.build/parent/computer-use-driver")
MAC_PYTHON = Path("plugin-tools/dsh-python")
WINDOWS = Path("os_adapter/windows/.build")
WINDOWS_FILES = ("computer-use-driver.exe", "computer-use-capture.exe", "Interop.NativeUIA.dll")


def host_target():
    if sys.implementation.name != "cpython" or sys.version_info[:2] != (3, 12):
        raise RuntimeError("Build the release with CPython 3.12.")
    key = (sys.platform, platform.machine().lower())
    targets = {("darwin", "arm64"): "darwin-arm64", ("win32", "amd64"): "win32-x64",
               ("win32", "x86_64"): "win32-x64"}
    if key not in targets:
        raise RuntimeError(f"No DSH release is configured for {key}.")
    return targets[key]


def checkout(repository, commit, source):
    subprocess.run(["git", "init", "--quiet", str(source)], check=True)
    git = ["git", "-C", str(source), "-c", "core.autocrlf=false", "-c", "core.longpaths=true"]
    subprocess.run([*git, "fetch", "--quiet", "--no-tags", "--depth=1", repository, commit], check=True)
    subprocess.run([*git, "checkout", "--quiet", "--detach", "FETCH_HEAD"], check=True)
    head = subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip()
    if head != commit:
        raise ValueError(f"Expected SDK {commit}, checked out {head}.")


def copy(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


def build_payload(source, stage, release, target):
    # Use upstream's package mapping, package data and distribution metadata. The
    # host builds its native components explicitly, so a failed compiler is fatal.
    env = {**os.environ, "COMPUTER_USE_PACKAGE_ONLY": "1", "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUTF8": "1"}
    metadata = stage.parent / "metadata"
    metadata.mkdir()
    subprocess.run([sys.executable, "setup.py", "--quiet", "build_py", "--build-lib", str(stage),
                    "dist_info", "--output-dir", str(metadata)], cwd=source, env=env, check=True)
    info, = metadata.glob("*.dist-info")
    shutil.copytree(info, stage / info.name)
    shutil.rmtree(stage / "computer_use/_resources")
    for name in ("pyproject.toml", "LICENSE", "OPEN_SOURCE_SOFTWARE_NOTICE.md"):
        copy(source / name, stage / name)

    if target == "darwin-arm64":
        copy(ROOT / "LICENSE", stage / "plugin-tools/LICENSE")
        subprocess.run(["xcrun", "clang", "-Os", "-mmacosx-version-min=14.0",
                        str(ROOT / "macos_worker/embedded_python.c"), "-o", str(stage / MAC_PYTHON)], check=True)
        copy(source / "os_adapter/macos/Package.swift", stage / "os_adapter/macos/Package.swift")
        build = "build_mac_os(sys.argv[1], configuration='release', parent_process=True)"
        native_files = [MAC_DRIVER]
    else:
        build = "build_windows(sys.argv[1])"
        native_files = [WINDOWS / name for name in WINDOWS_FILES]
    env["PYTHONPATH"] = str(stage)
    subprocess.run([sys.executable, "-c", "import sys\nfrom computer_use_native_tools.native import "
                    f"build_mac_os, build_windows\n{build}", str(source)], cwd=stage, env=env, check=True)
    for name in native_files:
        copy(source / name, stage / name)

    engine = runpy.run_path(str(source / "scripts/read_engine_build.py"))
    build_identity = engine["host_build"]()
    if not build_identity or build_identity.wheel_tag[0] != "cp312":
        raise RuntimeError("The build interpreter does not match the release extension ABI.")
    engine["build_read_engine"](source, stage / ENGINE / build_identity.filename)
    native_tools = runpy.run_path(str(source / "scripts/backend_artifacts.py"))
    project = tomllib.loads((source / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    system, architecture = target.split("-")
    manifest = {
        "schema": 1, "commit": release["commit"], "platform": system, "arch": architecture,
        "python": "3.12", "protocol": native_tools["protocol_version"](source),
        "dependencies": [*project["dependencies"], *project["optional-dependencies"]["mcp"]],
    }
    (stage / "sdk-runtime.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")


def archive_payload(stage, output):
    # Native compilers may emit build identifiers. Packaging the same tree
    # always produces identical bytes, independent of timestamps and host OS.
    with zipfile.ZipFile(output, "w") as archive:
        for path in sorted(stage.rglob("*")):
            if path.is_symlink():
                raise ValueError(f"Unexpected symlink in release payload: {path}")
            if path.is_file():
                name = path.relative_to(stage).as_posix()
                entry = zipfile.ZipInfo(name)
                executable = name in (MAC_DRIVER.as_posix(), MAC_PYTHON.as_posix()) or name.endswith(".exe")
                entry.create_system = 3
                entry.external_attr = (stat.S_IFREG | (0o755 if executable else 0o644)) << 16
                archive.writestr(entry, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--release", type=Path, default=ROOT / "runtime-release.json")
    parser.add_argument("--source", type=Path, help="Optional local Git repository containing the pinned commit")
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    parser.add_argument("--scratch", type=Path, help="Parent for temporary build directories")
    args = parser.parse_args()
    target = host_target()
    release = json.loads(args.release.read_text(encoding="utf-8"))
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    repository = str(args.source.expanduser().resolve(strict=True)) if args.source else release["repository"]
    with tempfile.TemporaryDirectory(prefix="dcu-", dir=args.scratch) as temp:
        work = Path(temp).resolve()
        source, stage = work / "s", work / "p"
        checkout(repository, release["commit"], source)
        build_payload(source, stage, release, target)
        name = release["assets"][target]["name"]
        with tempfile.TemporaryDirectory(prefix=".pack-", dir=output) as publication:
            asset = Path(publication) / name
            archive_payload(stage, asset)
            asset.replace(output / name)
    digest = hashlib.sha256((output / name).read_bytes()).hexdigest()
    print(f"{digest}  {name}", flush=True)


if __name__ == "__main__":
    main()
