"""A Windows MCP server owns its checkout until its stdio session ends."""

import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import time
import unittest
import venv

import runtime


@unittest.skipUnless(os.name == "nt", "Windows file sharing and MCP process lifetime")
class WindowsWorkerTest(unittest.TestCase):
    def test_worker_blocks_pruning_until_stdio_closes(self):
        with tempfile.TemporaryDirectory() as temporary:
            releases = Path(temporary)
            checkout = releases / "build-带空格 SDK"
            checkout.mkdir()
            (checkout / ".lease").touch()
            readonly = checkout / "packfile"
            readonly.touch()
            readonly.chmod(stat.S_IREAD)
            env = checkout / ".venv"
            venv.EnvBuilder(with_pip=False).create(env)
            site = env / "Lib/site-packages"
            for name in ("computer_use", "computer_use_mcp"):
                (site / name).mkdir()
                (site / name / "__init__.py").touch()
            (site / "computer_use/paths.py").write_text("def native_driver(): return {'command': 'driver.exe'}")
            metadata = site / "fixture-1.dist-info"
            metadata.mkdir()
            (metadata / "METADATA").write_text("Metadata-Version: 2.1\nName: fixture\nVersion: 1\n")
            (metadata / "entry_points.txt").write_text("[console_scripts]\ncomputer-use-mcp = computer_use_mcp.server:cli\n")
            (site / "computer_use_mcp/server.py").write_text(
                "import pathlib, sys\n"
                "def cli():\n"
                "    assert sys.argv[1:] == []\n"
                "    pathlib.Path('ready').touch()\n"
                "    sys.stdin.read()\n"
            )
            with subprocess.Popen([runtime.venv_command(checkout, "python"), "-I", runtime.__file__, "serve", checkout],
                                  stdin=subprocess.PIPE) as server:
                try:
                    deadline = time.monotonic() + 10
                    while not (checkout / "ready").exists() and time.monotonic() < deadline and server.poll() is None:
                        time.sleep(0.03)
                    self.assertTrue((checkout / "ready").exists())
                    runtime.prune(releases, set())
                    self.assertTrue(readonly.exists())
                    self.assertTrue((checkout / ".lease").exists())
                finally:
                    server.stdin.close()
                    server.wait(timeout=10)
            self.assertEqual(server.returncode, 0)
            runtime.prune(releases, set())
            self.assertFalse(checkout.exists())
