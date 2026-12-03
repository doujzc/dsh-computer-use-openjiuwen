"""Select the SwiftPM executable in MCP workers of SDKs that only resolve an app bundle."""

import os
import sys
from pathlib import Path


def configure_worker():
    if sys.orig_argv[1:3] != ["-m", "computer_use_mcp.runtime"]:
        return
    driver = os.environ.pop("DSH_COMPUTER_USE_DRIVER", None)
    if not driver:
        return
    # Child programs started by tool code keep the host's original module search path.
    own_directory = str(Path(__file__).resolve().parent)
    paths = [entry for entry in os.environ["PYTHONPATH"].split(os.pathsep) if entry != own_directory]
    if paths:
        os.environ["PYTHONPATH"] = os.pathsep.join(paths)
    else:
        del os.environ["PYTHONPATH"]

    try:
        from computer_use import paths as sdk_paths

        sdk_paths._MACOS_DRIVER = Path(driver).relative_to(Path.cwd())
        selected = sdk_paths.native_driver()["command"]
    except Exception as error:
        # Python otherwise logs and ignores exceptions in sitecustomize.
        raise SystemExit(f"Could not configure the DSH macOS driver: {error}") from error
    if selected != driver:
        raise SystemExit("The SDK worker could not select the standalone DSH driver.")


configure_worker()
