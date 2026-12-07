"""Extract the host launchers and unchanged SDK entry from the shared, versioned install kits."""

import argparse
import hashlib
import io
import zipfile
from pathlib import Path
from urllib.request import urlopen

BASE = "https://github.com/doujzc/computer-use-plugins/releases/download/desktop-plugins-v0.1.0/"
ROOT = Path(__file__).resolve().parents[1]
KITS = (
    ("macos-arm64", "darwin-arm64/uv", "cd2063b31e46aee6880e03fedecfbf4180f4d44dd3f5d36f42b41dc94b9bbd07"),
    ("windows-x64", "win32-x64/uv.exe", "bc3b396df47907bdd359ba965d912fcbeb6eb8b561cb5206d9b813cf89450de8"),
)


def prepare(cache):
    for platform, relative, expected in KITS:
        name = f"openjiuwen-desktop-{platform}-0.1.0.zip"
        if cache and (cache / name).exists():
            data = (cache / name).read_bytes()
        else:
            with urlopen(BASE + name, timeout=120) as source:
                data = source.read()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError(f"Unexpected SHA-256 for {name}")
        with zipfile.ZipFile(io.BytesIO(data)) as kit:
            binary = ROOT / "bin" / relative
            binary.parent.mkdir(parents=True, exist_ok=True)
            binary.write_bytes(kit.read(binary.name))
            binary.chmod(0o755)
            for entry in ("desktop.py", "LICENSE-uv"):
                (ROOT / entry).write_bytes(kit.read(entry))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--asset-cache", type=Path)
    prepare(parser.parse_args().asset_cache)
