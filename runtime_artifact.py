"""Install this plugin release's prebuilt CPython SDK with the DSH interpreter."""

import hashlib
import json
import os
import platform
import re
import shutil
import stat
import sys
import tempfile
import zipfile
from pathlib import Path, PurePosixPath, PureWindowsPath
from urllib.parse import quote
from urllib.request import Request, urlopen


PIN = Path(__file__).with_name("runtime-release.json")


def target_platform():
    if sys.implementation.name != "cpython" or sys.version_info[:2] != (3, 12):
        raise RuntimeError("The prebuilt SDK requires DSH's CPython 3.12 runtime")
    machine = platform.machine().lower()
    arch = {"amd64": "x64", "x86_64": "x64", "aarch64": "arm64"}.get(machine, machine)
    return sys.platform, arch


def release():
    target, arch = target_platform()
    pin = json.loads(PIN.read_bytes())
    asset = pin["assets"].get(f"{target}-{arch}")
    if not asset:
        raise ValueError(f"This plugin release has no prebuilt SDK for {target}-{arch}")
    checksum = asset["sha256"]
    if not re.fullmatch(r"[a-f0-9]{64}", checksum):
        raise ValueError("Invalid SHA-256 in the plugin's pinned SDK release")
    url = f"https://github.com/{pin['releaseRepository']}/releases/download/{quote(pin['tag'], safe='')}/{quote(asset['name'], safe='')}"
    identity = {
        "mode": "builtin", "repository": pin["repository"], "branch": pin["branch"], "commit": pin["commit"],
        "dirty": False, "fingerprint": checksum,
    }
    return identity, url


def extract(archive, checkout):
    with zipfile.ZipFile(archive) as payload:
        for entry in payload.infolist():
            name = entry.filename.rstrip("/")
            path = PurePosixPath(name)
            mode = entry.external_attr >> 16
            if (not path.parts or "\\" in name or PureWindowsPath(name).drive or path.is_absolute()
                    or ".." in path.parts or path.parts[0] in {".venv", ".lease", ".dsh-install.json", ".git"}
                    or stat.S_IFMT(mode) not in (0, stat.S_IFDIR, stat.S_IFREG)):
                raise ValueError(f"Invalid path in SDK archive: {name}")
            destination = checkout.joinpath(*path.parts)
            if entry.is_dir():
                destination.mkdir(parents=True, exist_ok=True)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                with payload.open(entry) as source, destination.open("xb") as output:
                    shutil.copyfileobj(source, output, 1 << 20)
                if mode & 0o111:
                    destination.chmod(0o755)


def fetch(checkout, identity, url):
    request = Request(url, headers={"User-Agent": "dsh-computer-use-openjiuwen"})
    with tempfile.TemporaryFile() as archive:
        with urlopen(request, timeout=90) as response:
            shutil.copyfileobj(response, archive, 1 << 20)
        archive.seek(0)
        if hashlib.file_digest(archive, "sha256").hexdigest() != identity["fingerprint"]:
            raise ValueError("Downloaded SDK archive failed SHA-256 verification")
        archive.seek(0)
        extract(archive, checkout)
    package = json.loads((checkout / "sdk-runtime.json").read_bytes())
    target, arch = target_platform()
    expected = {"schema": 1, "commit": identity["commit"], "platform": target, "arch": arch, "python": "3.12"}
    if any(package.get(key) != value for key, value in expected.items()):
        raise ValueError("The downloaded SDK does not match the pinned revision, platform or Python version")
    requirements = package["dependencies"]
    if not isinstance(requirements, list) or not all(isinstance(r, str) and r.strip() for r in requirements):
        raise ValueError("Invalid Python dependencies in the SDK archive")
    return requirements


def prepare_macos_python(checkout, launcher):
    # DSH's signed Python CLI has Library Validation enabled. Its embeddable runtime exposes the
    # standard CPython ABI; a plugin-owned executable can use it to load the plugin's native wheels.
    home = Path(sys.base_prefix) / "lib"
    library = (home / "libpython3.12.dylib").resolve(strict=True)
    extensions = (home / "python3.12" / "lib-dynload").resolve(strict=True)
    venv = checkout / ".venv"
    (venv / "lib/libdsh-python3.12.dylib").symlink_to(library)
    (venv / "lib/python3.12/lib-dynload").symlink_to(extensions, target_is_directory=True)
    binary = venv / "bin/python3.12"
    binary.unlink()
    shutil.copy2(launcher, binary)
    for name in ("python", "python3"):
        alias = binary.with_name(name)
        alias.unlink()
        alias.symlink_to(binary.name)


def install(checkout, python, requirements, run):
    run([sys.executable, "-I", "-m", "venv", str(checkout / ".venv")], timeout=180)
    launcher = checkout / "plugin-tools/dsh-python"
    if sys.platform == "darwin" and launcher.is_file():
        prepare_macos_python(checkout, launcher)
    if requirements:
        run([python, "-I", "-m", "pip", "--disable-pip-version-check", "install", "--no-input",
             "--only-binary=:all:", "--", *requirements], timeout=900)
    site = Path(json.loads(run(
        [python, "-I", "-c", "import json,sysconfig; print(json.dumps(sysconfig.get_path('purelib')))"], capture=True,
    )))
    # Both the isolated permission process and every new MCP worker see the same verified SDK and driver.
    # CPython 3.12 reads .pth files in the locale encoding on Windows; this relative path contains only "..".
    (site / "dsh-openjiuwen-sdk.pth").write_text(os.path.relpath(checkout, site) + "\n", encoding="ascii")
