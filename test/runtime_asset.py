"""Exercise the published ZIP from an empty directory on its native platform."""

import argparse
import asyncio
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import stat
import subprocess
import sys
import tempfile
import zipfile


def unpack(asset, root):
    with zipfile.ZipFile(asset) as archive:
        names = set()
        for entry in archive.infolist():
            name = PurePosixPath(entry.filename)
            mode = entry.external_attr >> 16
            if (name.as_posix() != entry.filename or name.is_absolute() or ".." in name.parts
                    or "\\" in entry.filename or ":" in entry.filename or not stat.S_ISREG(mode)
                    or entry.filename.casefold() in names):
                raise ValueError(f"Invalid release member {entry.filename!r}.")
            names.add(entry.filename.casefold())
            path = Path(archive.extract(entry, root))
            if mode & 0o111:
                path.chmod(0o755)


async def check_runtime(root, manifest):
    from computer_use.interaction.read.accessibility._native import require_read_engine
    from computer_use.native.connection import Connection
    from computer_use.paths import native_driver, repository_root
    from computer_use.protocol.session import NATIVE_PROTOCOL_VERSION
    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    assert repository_root() == root
    package = importlib.metadata.distribution("openjiuwen-computeruse")
    assert Path(package.locate_file("")).resolve() == root
    cli, = package.entry_points.select(group="console_scripts", name="computer-use-mcp")
    assert callable(cli.load())
    engine = require_read_engine()
    assert Path(engine.__file__).resolve().is_relative_to(root)
    assert hasattr(engine, "NativeReadReferences") and callable(engine.open_read_envelope)
    assert (Path(engine.__file__).parent / "_ax_read_licenses/THIRD_PARTY_LICENSES.txt").stat().st_size > 0
    assert NATIVE_PROTOCOL_VERSION == manifest["protocol"]
    native = Path(native_driver()["command"])
    if sys.platform == "darwin":
        assert native == root / "os_adapter/macos/.build/parent/computer-use-driver"
        assert os.access(native, os.X_OK)
        launcher = root / "plugin-tools/dsh-python"
        assert os.access(launcher, os.X_OK) and (root / "plugin-tools/LICENSE").is_file()
        # DSH distributes libpython separately. Exercise the same layout with
        # the test host's CPython library and standard library on a hosted runner.
        with tempfile.TemporaryDirectory(prefix="dcu-python-") as home:
            base = Path(sys.base_prefix)
            host_library = next(path for path in (base / "lib/libpython3.12.dylib", base / "Python") if path.is_file())
            binary, lib = Path(home) / "bin/python3.12", Path(home) / "lib"
            binary.parent.mkdir()
            lib.mkdir()
            shutil.copy2(launcher, binary)
            (lib / "libdsh-python3.12.dylib").symlink_to(host_library)
            (lib / "python3.12").symlink_to(base / "lib/python3.12", target_is_directory=True)
            verify = ("import importlib.util, ssl, sys; assert sys.version_info[:2] == (3, 12); "
                      "s = importlib.util.spec_from_file_location('_ax_read', sys.argv[1]); "
                      "m = importlib.util.module_from_spec(s); s.loader.exec_module(m); "
                      "assert hasattr(m, 'NativeReadReferences')")
            subprocess.run([str(binary), "-I", "-c", verify, engine.__file__], timeout=15, check=True)
    else:
        assert native == root / "os_adapter/windows/.build/computer-use-driver.exe"
        assert all(native.with_name(name).is_file() for name in ("computer-use-capture.exe", "Interop.NativeUIA.dll"))
    connection = Connection(lambda: None, allow_global_input=False)
    try:
        hello = await connection.connect(timeout_ms=10000)
        assert hello["platform"] == {"darwin": "macos", "win32": "windows"}[sys.platform]
        assert "nativeOperations" in hello["capabilities"]
    finally:
        connection.close()
        await connection.wait_closed()

    entry = "import sys; sys.path.insert(0,sys.argv.pop(1)); from computer_use_mcp.server import cli; cli()"
    params = StdioServerParameters(command=sys.executable, args=["-I", "-c", entry, str(root)],
                                  env={"COMPUTER_USE_MACOS_DRIVER": "parent"})
    async with stdio_client(params) as (reader, writer), ClientSession(reader, writer) as client:
        initialized = await client.initialize()
        assert initialized.capabilities.experimental["computer-use-preview"]["version"] == 2
        listing = await client.list_tools()
        assert "computer_use" in [tool.name for tool in listing.tools]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("asset", type=Path, nargs="?")
    parser.add_argument("--release", type=Path, default=Path(__file__).resolve().parents[1] / "runtime-release.json")
    parser.add_argument("--locked", action="store_true", help="Also check the final published SHA-256")
    parser.add_argument("--root", type=Path, help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.root:
        sys.path.insert(0, str(args.root))
        os.environ["COMPUTER_USE_MACOS_DRIVER"] = "parent"
        manifest = json.loads((args.root / "sdk-runtime.json").read_text(encoding="utf-8"))
        asyncio.run(check_runtime(args.root, manifest))
        return

    if not args.asset:
        parser.error("supply the release ZIP for this platform")
    release = json.loads(args.release.read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory(prefix="dcu-test-") as temp:
        root = Path(temp).resolve()
        unpack(args.asset, root)
        manifest = json.loads((root / "sdk-runtime.json").read_text(encoding="utf-8"))
        target = f'{manifest["platform"]}-{manifest["arch"]}'
        record = release["assets"][target]
        assert manifest["schema"] == 1 and manifest["commit"] == release["commit"]
        assert manifest["python"] == "3.12" and sys.version_info[:2] == (3, 12)
        assert manifest["platform"] == sys.platform and args.asset.name == record["name"]
        assert all((root / name).is_file() for name in ("LICENSE", "OPEN_SOURCE_SOFTWARE_NOTICE.md"))
        if args.locked:
            assert hashlib.sha256(args.asset.read_bytes()).hexdigest() == record["sha256"]
        subprocess.run([sys.executable, "-I", str(Path(__file__).resolve()), "--root", str(root)],
                       cwd=root.parent, timeout=60, check=True)
        print(f'Verified {target}, CPython {manifest["python"]}, native protocol {manifest["protocol"]}, '
              f'MCP computer_use and preview, SDK {manifest["commit"]}')


if __name__ == "__main__":
    main()
