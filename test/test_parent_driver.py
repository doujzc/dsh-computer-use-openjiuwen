"""Exercise driver selection in a fresh MCP worker process, including the legacy SDK layout."""

import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import venv


RUNTIME = Path(__file__).resolve().parents[1] / "runtime.py"


@unittest.skipUnless(sys.platform == "darwin", "macOS parent-driver integration")
class ParentDriverTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.checkout = Path(temporary.name).resolve()
        (self.checkout / ".lease").touch()
        env = self.checkout / ".venv"
        venv.EnvBuilder(with_pip=False, symlinks=True).create(env)
        self.python = env / "bin/python"
        site = Path(subprocess.check_output(
            [self.python, "-c", "import sysconfig; print(sysconfig.get_path('purelib'))"], text=True,
        ).strip())
        for package in ("computer_use", "computer_use_mcp"):
            (site / package).mkdir()
            (site / package / "__init__.py").touch()
        (site / "computer_use/paths.py").write_text(
            'from pathlib import Path\nimport os\n'
            '_MACOS_DRIVER = Path("Jiuwen CUA.app/Contents/MacOS/computer-use-driver")\n'
            'def native_driver():\n'
            '    direct = Path("parent/computer-use-driver")\n'
            '    enabled = direct.exists() and os.getenv("COMPUTER_USE_MACOS_DRIVER") == "parent"\n'
            '    return {"command": str(Path.cwd() / (direct if enabled else _MACOS_DRIVER))}\n'
        )
        (site / "computer_use_mcp/runtime.py").write_text(
            'import json, os, sys\nfrom computer_use.paths import native_driver\n'
            'print(json.dumps({"driver": native_driver()["command"], "path": os.getenv("PYTHONPATH"), '
            '"hook": getattr(sys.modules.get("sitecustomize"), "__file__", None)}))\n'
        )
        command = env / "bin/computer-use-mcp"
        command.write_text('#!/bin/sh\nexec "$(dirname "$0")/python" -m computer_use_mcp.runtime\n')
        command.chmod(0o755)
        self.build_driver("Jiuwen CUA.app/Contents/MacOS")

    def build_driver(self, relative):
        driver = self.checkout / relative / "computer-use-driver"
        driver.parent.mkdir(parents=True, exist_ok=True)
        driver.write_text('#!/bin/sh\ntest "$1" = "--check-permissions" || exit 2\nprintf \'{"driver":"%s"}\\n\' "$0"\n')
        driver.chmod(0o755)
        return str(driver)

    def launch(self, command, *, check=True):
        return subprocess.run([self.python, "-I", RUNTIME, command, self.checkout],
                              env={**os.environ, "PYTHONPATH": str(self.checkout / "original-path")},
                              capture_output=True, text=True, check=check)

    def test_public_develop_worker_and_permission_check_use_same_standalone_binary(self):
        driver = self.build_driver("os_adapter/macos/.build/release")
        worker = json.loads(self.launch("serve").stdout)
        self.assertEqual(worker["driver"], driver)
        self.assertEqual(Path(worker["hook"]).resolve(), RUNTIME.parent / "macos_worker/sitecustomize.py")
        self.assertEqual(worker["path"], str(self.checkout / "original-path"))
        self.assertEqual(json.loads(self.launch("permissions").stdout)["driver"], driver)

    def test_native_parent_mode_uses_sdk_resolution_without_the_compatibility_hook(self):
        driver = self.build_driver("parent")
        worker = json.loads(self.launch("serve").stdout)
        self.assertEqual(worker["driver"], driver)
        self.assertNotEqual(worker["hook"], str(RUNTIME.parent / "macos_worker/sitecustomize.py"))
        self.assertEqual(json.loads(self.launch("permissions").stdout)["driver"], driver)

    def test_missing_standalone_product_reports_rebuild_even_when_app_exists(self):
        for command in ("permissions", "serve"):
            with self.subTest(command=command):
                result = self.launch(command, check=False)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("Sync and update", result.stderr)
