import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from uuid import uuid4

import runtime_owner as owner


FAMILY = """
import os, signal, subprocess, sys, time
from pathlib import Path
root, role = sys.argv[1:]
Path(root, role).write_text(str(os.getpid()))
if role == "server":
    subprocess.Popen([sys.executable, __file__, root, "worker"])
if role == "worker":
    subprocess.Popen([sys.executable, __file__, root, "driver"])
if os.name != "nt":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
time.sleep(45)
"""


def running(pid):
    if os.name == "nt":
        import ctypes
        from ctypes import wintypes
        api = ctypes.WinDLL("kernel32", use_last_error=True)
        api.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        api.OpenProcess.restype = wintypes.HANDLE
        handle = api.OpenProcess(0x100000, False, pid)
        if not handle:
            return False
        try:
            return api.WaitForSingleObject(wintypes.HANDLE(handle), 0) == 258
        finally:
            api.CloseHandle(wintypes.HANDLE(handle))
    return any(item[0] == pid for item in owner.processes())


def until(predicate):
    limit = time.monotonic() + 10
    while not predicate():
        if time.monotonic() >= limit:
            raise AssertionError("Timed out waiting for fixture process")
        time.sleep(0.025)


class OwnerTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.fixture = self.root / "family.py"
        self.fixture.write_text(FAMILY)

    def ticket(self):
        token = str(uuid4())
        (self.root / owner.TICKETS / token).mkdir(parents=True)
        return token

    def serve(self, token, *script):
        return subprocess.Popen([sys.executable, "-I", owner.__file__, "serve", self.root, token, *script],
                                env=dict(os.environ, DSH_OPENJIUWEN_OWNER=token),
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)

    def cleanup_from_new_host(self, *tokens):
        subprocess.run([sys.executable, "-I", owner.__file__, "clean", self.root, *tokens],
                       check=True, timeout=10)

    def test_reclaims_real_worker_and_driver_and_spares_other_session(self):
        first, other = self.ticket(), self.ticket()
        server = self.serve(first, self.fixture, self.root, "server")
        bystander = self.serve(other, self.fixture, self.root, "other")
        try:
            until(lambda: (self.root / "driver").exists() and (self.root / "other").exists())
            worker = int((self.root / "worker").read_text())
            driver = int((self.root / "driver").read_text())
            if os.name != "nt":
                # Lose the actual root PID before recovery. The native driver still
                # owns its inherited SDK resources, just like "Native cleanup: pending".
                server.kill()
                server.wait(timeout=5)
                self.assertTrue(running(driver))
            self.cleanup_from_new_host(first)
            server.wait(timeout=5)
            self.assertFalse(running(worker))
            self.assertFalse(running(driver))
            self.assertIsNone(bystander.poll())
            self.cleanup_from_new_host()
            bystander.wait(timeout=5)
            fresh = self.ticket()
            success = self.root / "answer.py"
            success.write_text("print(42)")
            self.assertEqual(self.serve(fresh, success).wait(timeout=10), 0)
            self.cleanup_from_new_host()
            self.assertEqual(list((self.root / owner.TICKETS).iterdir()), [])
        finally:
            self.cleanup_from_new_host()
            for process in (server, bystander):
                if process.poll() is None:
                    process.kill()
                process.wait(timeout=5)

    def test_reset_before_containment_prevents_dispatch(self):
        token = self.ticket()
        self.cleanup_from_new_host()
        self.assertNotEqual(self.serve(token, self.fixture, self.root, "late").wait(timeout=5), 0)
        self.assertFalse((self.root / "late").exists())

    @unittest.skipUnless(sys.platform == "darwin", "Legacy standalone macOS driver path")
    def test_only_plugin_owned_legacy_orphan_is_reclaimed(self):
        driver = self.root / "releases/build-0123456789ab/os_adapter/macos/.build/parent/computer-use-driver"
        driver.parent.mkdir(parents=True)
        # A standalone SDK build is an ordinary user executable. Copying an
        # Apple platform binary here can preserve different code-signing policy.
        subprocess.run(["/usr/bin/cc", "-x", "c", "-o", driver, "-"], check=True, text=True,
                       input="#include <unistd.h>\nint main(void) { sleep(45); return 0; }")
        env = dict(os.environ, COMPUTER_USE_MACOS_DRIVER="parent", COMPUTER_USE_PREVIEW_LOCAL_MEDIA="1")
        # Same installed executable can also be started manually.
        control = subprocess.Popen([driver, "45"])
        self.addCleanup(lambda: (control.kill(), control.wait()) if control.poll() is None else None)
        parent = subprocess.run([sys.executable, "-c",
                                 "import subprocess, sys; print(subprocess.Popen([sys.argv[1], '45'], "
                                 "stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).pid)",
                                 driver], env=env, capture_output=True, text=True, check=True)
        pid = int(parent.stdout)
        self.addCleanup(lambda: os.kill(pid, 9) if running(pid) else None)
        until(lambda: any(item[0] == pid and item[1] == 1 for item in owner.processes()))
        import ctypes
        path = ctypes.create_string_buffer(4096)
        ctypes.CDLL("/usr/lib/libproc.dylib").proc_pidpath(pid, path, len(path))
        _, env_read = owner.darwin_args(pid)
        markers = [name for name in (b"COMPUTER_USE_PREVIEW_LOCAL_MEDIA=1", b"COMPUTER_USE_MACOS_DRIVER=parent")
                   if name in env_read]
        self.assertIn(pid, owner.legacy_macos_processes(self.root),
                      f"fixture={driver}, kernel image={path.value!r}, launch markers={markers!r}")
        self.cleanup_from_new_host()
        self.assertFalse(running(pid))
        self.assertIsNone(control.poll())

    @unittest.skipUnless(os.name == "nt", "Legacy Windows stdio launch command")
    def test_legacy_windows_mcp_is_scoped_to_its_managed_build(self):
        build = self.root / "releases/build-0123456789ab"
        build.mkdir(parents=True)
        (build / ".lease").touch()
        script = self.root / "old plugin/runtime.py"
        script.parent.mkdir()
        script.write_text("import time; time.sleep(45)")
        (script.parent / "package.json").write_text('{"name":"dsh-openjiuwen-computer-use"}')
        outside = self.root / "other installation/releases/build-0123456789ab"
        old = subprocess.Popen([sys.executable, "-I", script, "serve", build])
        other = subprocess.Popen([sys.executable, "-I", script, "serve", outside])
        try:
            self.cleanup_from_new_host()
            old.wait(timeout=5)
            self.assertIsNone(other.poll())
        finally:
            for process in (old, other):
                if process.poll() is None:
                    process.kill()
                process.wait(timeout=5)

    @unittest.skipIf(os.name == "nt", "POSIX PID/group reuse")
    def test_stale_group_record_cannot_kill_an_unmarked_process(self):
        token = self.ticket()
        control = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(45)"], start_new_session=True)
        try:
            (self.root / owner.TICKETS / token / str(control.pid)).touch()
            self.cleanup_from_new_host()
            self.assertIsNone(control.poll())
        finally:
            control.kill()
            control.wait()
