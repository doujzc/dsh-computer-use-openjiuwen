"""Write a release manifest from the exact archives selected for publication."""

import argparse
import hashlib
import json
from pathlib import Path
import zipfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--release", type=Path, default=Path(__file__).resolve().parents[1] / "runtime-release.json")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    release = json.loads(args.release.read_text(encoding="utf-8"))
    for target, asset in release["assets"].items():
        archive = args.directory / asset["name"]
        with zipfile.ZipFile(archive) as bundle:
            manifest = json.loads(bundle.read("sdk-runtime.json"))
        if (manifest["schema"] != 1 or manifest["commit"] != release["commit"] or manifest["python"] != "3.12"
                or f'{manifest["platform"]}-{manifest["arch"]}' != target):
            raise ValueError(f"{archive.name} does not match the pinned release for {target}.")
        asset["sha256"] = hashlib.sha256(archive.read_bytes()).hexdigest()
    args.output.write_text(json.dumps(release, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
