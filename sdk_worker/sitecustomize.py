"""Install the plugin's optional observers inside its own SDK worker."""

import os
import sys
from pathlib import Path


def configure_worker():
    if sys.orig_argv[1:3] != ["-m", "computer_use_mcp.runtime"]:
        return
    driver = os.environ.pop("DSH_COMPUTER_USE_DRIVER", None)
    monitor = os.environ.pop("DSH_COMPUTER_USE_MONITOR", None)
    if not (driver or monitor):
        return
    # Child programs started by tool code keep the host's original module search path.
    own_directory = str(Path(__file__).resolve().parent)
    paths = [entry for entry in os.environ["PYTHONPATH"].split(os.pathsep) if entry != own_directory]
    if paths:
        os.environ["PYTHONPATH"] = os.pathsep.join(paths)
    else:
        del os.environ["PYTHONPATH"]

    if monitor:
        try:
            from monitor_capture import install
            install(monitor, os.environ["DSH_OPENJIUWEN_OWNER"])
        except Exception as error:  # noqa: BLE001 - a broken observer must not stop an SDK worker
            print(f"Computer Use monitor unavailable: {type(error).__name__}", file=sys.stderr)
    if not driver:
        return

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
