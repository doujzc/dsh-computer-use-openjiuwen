import hashlib
import json
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import runtime
import runtime_artifact as artifact


class PrebuiltSdkTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.checkout = self.root / "有空格 SDK"
        self.checkout.mkdir()
        self.archive = self.root / "sdk.zip"
        self.package = {"schema": 1, "commit": "d" * 40, "platform": "darwin", "arch": "arm64",
                        "python": "3.12", "dependencies": []}
        target = patch.object(artifact, "target_platform", return_value=("darwin", "arm64"))
        target.start()
        self.addCleanup(target.stop)

    def pack(self):
        with zipfile.ZipFile(self.archive, "w") as archive:
            archive.writestr("sdk-runtime.json", json.dumps(self.package))
            archive.writestr("fixture_sdk.py", "VERSION = 'pinned'\n")
            exe = zipfile.ZipInfo("os_adapter/macos/.build/parent/computer-use-driver")
            exe.external_attr = (stat.S_IFREG | 0o755) << 16
            archive.writestr(exe, "#!/bin/sh\nexit 0\n")
        return {"commit": "d" * 40, "fingerprint": hashlib.sha256(self.archive.read_bytes()).hexdigest()}

    def test_source_revision_and_sha_are_both_verified_before_install(self):
        identity = self.pack()
        with self.assertRaisesRegex(ValueError, "SHA-256"):
            artifact.fetch(self.checkout, {**identity, "fingerprint": "0" * 64}, self.archive.as_uri())
        self.assertEqual(list(self.checkout.iterdir()), [])
        self.package["commit"] = "f" * 40
        with self.assertRaisesRegex(ValueError, "pinned revision"):
            artifact.fetch(self.checkout, self.pack(), self.archive.as_uri())

    def test_prebuilt_runs_with_this_interpreter_and_no_build_commands(self):
        identity = self.pack()
        self.assertEqual(artifact.fetch(self.checkout, identity, self.archive.as_uri()), [])
        python = str(runtime.venv_command(self.checkout, "python"))
        wheel_dir = self.root / "wheels"
        wheel_dir.mkdir()
        wheel = wheel_dir / "fixture_dependency-1.0-py3-none-any.whl"
        metadata = "fixture_dependency-1.0.dist-info/"
        with zipfile.ZipFile(wheel, "w") as archive:
            archive.writestr("fixture_dependency.py", "VALUE = 3\n")
            archive.writestr(metadata + "METADATA", "Metadata-Version: 2.1\nName: fixture-dependency\nVersion: 1.0\n")
            archive.writestr(metadata + "WHEEL", "Wheel-Version: 1.0\nRoot-Is-Purelib: true\nTag: py3-none-any\n")
            archive.writestr(metadata + "RECORD", "")
        def run(args, **options):
            self.assertIn(str(args[0]), [sys.executable, python])
            with (self.root / "output.log").open("a", encoding="utf-8") as log:
                return runtime.run_logged(log, args, cwd=self.checkout, **options)
        artifact.install(self.checkout, python, [wheel.as_uri()], run)
        self.assertIn(str(self.checkout), (self.root / "output.log").read_bytes().decode("utf-8", errors="replace"))
        result = subprocess.check_output([python, "-I", "-c",
            "import fixture_sdk,fixture_dependency; print(fixture_sdk.VERSION,fixture_dependency.VALUE)"], text=True)
        self.assertEqual(result.strip(), "pinned 3")
        self.assertTrue((self.checkout / "os_adapter/macos/.build/parent/computer-use-driver").is_file())

    def test_zip_cannot_escape_its_installation(self):
        with zipfile.ZipFile(self.archive, "w") as archive:
            archive.writestr("../escape", "")
        with self.assertRaisesRegex(ValueError, "Invalid path"):
            artifact.extract(self.archive, self.checkout)
        self.assertFalse((self.root / "escape").exists())

    def test_local_export_without_git_can_be_fingerprinted_and_copied(self):
        (self.checkout / "source.py").write_text("previous = 1")
        generated = self.checkout / ".venv"
        generated.mkdir()
        (generated / "irrelevant").touch()
        self.assertIsNone(runtime.snapshot(self.checkout)["commit"])
        destination = self.root / "copied"
        destination.mkdir()
        self.assertEqual(runtime.snapshot(self.checkout, destination), runtime.snapshot(self.checkout))
        self.assertEqual([p.name for p in destination.iterdir()], ["source.py"])

    @unittest.skipUnless(sys.platform == "darwin" and shutil.which("clang"), "macOS plugin launcher toolchain")
    def test_dsh_python_can_import_a_third_party_native_library_in_the_plugin_venv(self):
        dsh = Path("/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/python")
        bootstrap = dsh / "bin/python3.12"
        if not bootstrap.is_file():
            self.skipTest("DSH's signed macOS runtime is not installed")
        plugin = Path(runtime.__file__).resolve().parent
        tools = self.checkout / "plugin-tools"
        tools.mkdir()
        subprocess.run(["clang", plugin / "macos_worker/embedded_python.c", "-o", tools / "dsh-python"], check=True)
        source = self.root / "fixture.c"
        source.write_text("int fixture_version(void) { return 17; }")
        library = self.root / "third-party.dylib"
        subprocess.run(["clang", "-dynamiclib", source, "-o", library], check=True)
        python = runtime.venv_command(self.checkout, "python")
        subprocess.run([bootstrap, "-I", "-c", (
            "import subprocess,sys\nfrom pathlib import Path\nsys.path.insert(0,sys.argv[1])\n"
            "from runtime_artifact import install\n"
            "def run(args, capture=False, **kwargs):\n"
            "    return subprocess.run(args, capture_output=capture, check=True, text=True, **kwargs).stdout\n"
            "install(Path(sys.argv[2]),sys.argv[3],[],run)\n"
        ), str(plugin), self.checkout, python], check=True)
        result = subprocess.check_output([python, "-I", "-c",
            "import ctypes,sys; print(ctypes.CDLL(sys.argv[1]).fixture_version())", library], text=True)
        self.assertEqual(result.strip(), "17")


if __name__ == "__main__":
    unittest.main()
