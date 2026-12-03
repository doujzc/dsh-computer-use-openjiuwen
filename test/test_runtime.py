import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import runtime
from runtime_sources import snapshot


class SyncTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.source = self.root / "本机 source #1"
        self.home = self.root / "runtime"
        self.git("init", "-q", "-b", "develop", str(self.source))
        self.commit("first")
        real_run = subprocess.run

        def run(args, **options):
            command = Path(args[0])
            checkout = options.get("cwd")
            if args[:2] == ["uv", "sync"]:
                python = runtime.venv_command(checkout, "python")
                python.parent.mkdir(parents=True)
                python.touch()
                return subprocess.CompletedProcess(args, 0)
            if checkout and command == runtime.venv_command(checkout, "computer-use-build"):
                return subprocess.CompletedProcess(args, 0)
            if checkout and command == runtime.venv_command(checkout, "python"):
                if not command.is_file():
                    raise FileNotFoundError(command)
                tools = [{"name": "computer_use"}, {"name": "computer_use_reset"}]
                record = {"tools": tools, "driver": str(checkout / "driver"),
                          "capabilities": {"decisions": False, "compile": False}}
                return subprocess.CompletedProcess(args, int((checkout / "fail-probe").exists()), json.dumps(record))
            return real_run(args, **options)

        runner = patch.object(subprocess, "run", side_effect=run)
        runner.start()
        self.addCleanup(runner.stop)

    def git(self, *args):
        cwd = self.source if self.source.exists() else self.root
        return subprocess.check_output(["git", "-c", "user.name=Fixture", "-c", "user.email=test@example.invalid", *args],
                                       cwd=cwd, text=True, stderr=subprocess.PIPE).strip()

    def commit(self, value):
        (self.source / "note").write_text(value)
        self.git("add", ".")
        self.git("commit", "-qm", value)
        return self.git("rev-parse", "HEAD")

    def sync(self, branch="develop"):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            runtime.sync(self.home, str(self.source), branch)
        self.events = output.getvalue().splitlines()
        return json.loads((self.home / "active.json").read_text())

    def test_progress_follows_the_work_for_install_and_reuse(self):
        self.sync()
        self.assertEqual([event.split()[0] for event in self.events],
                         ["check", "fetch", "install", "build", "verify", "updated"])
        offset = int(self.events[3].split()[1])
        self.assertIn(b"computer-use-build", (self.home / "sync.log").read_bytes()[offset:].splitlines()[0])
        self.sync()
        self.assertEqual(self.events, ["check", "verifyCurrent", "current"])

    def test_syncs_branch_tip_and_preserves_live_runtime_on_failed_build(self):
        first = self.sync()
        self.assertEqual(self.sync()["directory"], first["directory"])
        self.git("switch", "-qc", "feature/plugin")
        second = self.commit("second")
        self.assertEqual(self.sync("feature/plugin")["commit"], second)
        (self.source / "fail-probe").touch()
        self.commit("broken")
        with self.assertRaises(RuntimeError):
            self.sync("feature/plugin")
        self.assertEqual(json.loads((self.home / "active.json").read_text())["commit"], second)
        self.assertEqual(len(list((self.home / "releases").iterdir())), 2)
        with self.assertRaises(RuntimeError):
            self.sync("missing")
        self.assertEqual(self.git("status", "--porcelain"), "")

    def test_same_commit_repairs_a_missing_runtime(self):
        first = self.sync()
        runtime.venv_command(self.home / "releases" / first["directory"], "python").unlink()
        repaired = self.sync()
        self.assertEqual([event.split()[0] for event in self.events],
                         ["check", "verifyCurrent", "fetch", "install", "build", "verify", "updated"])
        self.assertEqual(first["commit"], repaired["commit"])
        self.assertNotEqual(first["directory"], repaired["directory"])

    def test_check_reads_the_branch_tip_without_installing_or_changing_settings(self):
        self.assertEqual(runtime.check(str(self.source), "develop"), self.git("rev-parse", "HEAD"))
        self.assertFalse(self.home.exists())
        installed = self.sync()
        before = {p.name: p.read_bytes() for p in self.home.iterdir() if p.is_file()}
        self.git("switch", "-qc", "feature/check")
        tip = self.commit("new tip")
        self.assertNotEqual(tip, installed["commit"])
        self.assertEqual(runtime.check(str(self.source), "feature/check"), tip)
        with self.assertRaisesRegex(RuntimeError, "not found"):
            runtime.check(str(self.source), "absent")
        self.assertEqual(before, {p.name: p.read_bytes() for p in self.home.iterdir() if p.is_file()})

    def test_local_copy_follows_worktree_files_and_is_immutable_after_activation(self):
        (self.source / ".gitignore").write_text("/scratch\n")
        (self.source / "remove-me").touch()
        self.commit("initial worktree")
        (self.source / "remove-me").unlink()
        (self.source / "note").write_text("uncommitted")
        (self.source / "new file").write_text("untracked")
        (self.source / "scratch").touch()
        identity = snapshot(self.source)
        self.assertEqual(identity["branch"], "develop")
        self.assertTrue(identity["dirty"])
        runtime.install_runtime(self.home, "local", str(self.source))
        active = json.loads((self.home / "active.json").read_text())
        installed = self.home / "releases" / active["directory"]
        self.assertEqual(identity, {key: active[key] for key in identity})
        self.assertEqual((installed / "note").read_text(), "uncommitted")
        self.assertEqual((installed / "new file").read_text(), "untracked")
        self.assertFalse((installed / "remove-me").exists())
        self.assertFalse((installed / "scratch").exists())
        self.assertFalse((self.source / ".venv").exists())
        (self.source / "scratch").write_text("ignored")
        self.assertEqual(snapshot(self.source), identity)
        (self.source / "new file").write_text("later")
        self.assertNotEqual(snapshot(self.source)["fingerprint"], identity["fingerprint"])
        self.assertEqual((installed / "new file").read_text(), "untracked")
        runtime.install_runtime(self.home, "local", str(self.source))
        self.assertNotEqual(json.loads((self.home / "active.json").read_text())["directory"], active["directory"])

    def test_local_change_during_copy_keeps_previous_activation(self):
        original = self.sync()
        def changing(source, destination=None):
            if destination:
                (source / "note").write_text("changed during install")
            return snapshot(source, destination)
        with patch.object(runtime, "snapshot", changing), self.assertRaisesRegex(RuntimeError, "changed"):
            runtime.install_runtime(self.home, "local", str(self.source))
        self.assertEqual(json.loads((self.home / "active.json").read_text()), original)
        self.assertEqual([d.name for d in (self.home / "releases").iterdir()], [original["directory"]])

    def test_existing_development_install_is_migrated_without_recompilation(self):
        initial = self.sync()
        old_keys = ("repository", "branch", "commit", "directory", "tools")
        runtime.atomic_json(self.home / "active.json", {key: initial[key] for key in old_keys})
        migrated = self.sync()
        self.assertEqual(migrated, initial)
        self.assertEqual(self.events, ["check", "verifyCurrent", "current"])

    def test_cached_builtin_can_be_restored_after_several_source_installs(self):
        identity = {"mode": "builtin", "repository": "public", "branch": "develop",
                    "commit": "c" * 40, "fingerprint": "a" * 64, "dirty": False}
        def install(checkout, python, requirements, run):
            path = Path(python)
            path.parent.mkdir(parents=True)
            path.touch()
        with (patch.object(runtime.runtime_artifact, "release", return_value=(identity, "url")),
              patch.object(runtime.runtime_artifact, "fetch", return_value=[]) as fetch,
              patch.object(runtime.runtime_artifact, "install", install)):
            runtime.install_runtime(self.home, "builtin")
            pinned = json.loads((self.home / "active.json").read_text())
            self.sync()
            self.commit("next")
            self.sync()
            runtime.install_runtime(self.home, "builtin")
            self.assertEqual(json.loads((self.home / "active.json").read_text()), pinned)
            self.assertEqual(fetch.call_count, 1)

    def test_another_hosts_first_use_waits_for_the_global_source_install(self):
        installed = self.sync()
        pending = self.home / "active.json"
        pending.unlink()
        log = (self.home / "sync.log").read_bytes()
        with (self.home / "sync.lock").open("a+b") as lock:
            runtime.lock_sync(lock)
            child = subprocess.Popen(
                [sys.executable, "-I", runtime.__file__, "ensure", self.home],
                stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
            )
            try:
                self.assertEqual(child.stdout.readline().strip(), "check")
                # The source installer publishes while the second host is waiting for this lock.
                runtime.atomic_json(pending, installed)
            except BaseException:
                child.kill()
                child.communicate()
                raise
        stdout, stderr = child.communicate(timeout=15)
        self.assertEqual(child.returncode, 0, stderr)
        self.assertEqual(stdout.strip(), "current")
        self.assertEqual(json.loads(pending.read_text()), installed)
        self.assertEqual((self.home / "sync.log").read_bytes(), log)

    def test_first_use_upgrades_a_changed_builtin_pin_only_after_verification(self):
        installed = self.sync()
        previous = {**installed, "mode": "builtin", "fingerprint": "a" * 64}
        path = self.home / "active.json"
        runtime.atomic_json(path, previous)
        # A rebuilt download may carry the same upstream commit and a different archive SHA-256.
        identity = {key: previous[key] for key in ("mode", "repository", "branch", "commit", "dirty")}
        identity["fingerprint"] = "b" * 64
        def install(checkout, python, requirements, run):
            executable = Path(python)
            executable.parent.mkdir(parents=True)
            executable.touch()
        with patch.object(runtime.runtime_artifact, "release", return_value=(identity, "https://example.invalid/asset")):
            with (patch.object(runtime.runtime_artifact, "fetch", side_effect=ValueError("invalid SHA")),
                  self.assertRaisesRegex(ValueError, "invalid SHA")):
                runtime.install_runtime(self.home, "ensure")
            self.assertEqual(json.loads(path.read_text()), previous)
            with (patch.object(runtime.runtime_artifact, "fetch", return_value=[]) as fetch,
                  patch.object(runtime.runtime_artifact, "install", install)):
                runtime.install_runtime(self.home, "ensure")
                upgraded = json.loads(path.read_text())
                self.assertEqual(upgraded["fingerprint"], identity["fingerprint"])
                self.assertNotEqual(upgraded["directory"], previous["directory"])
                runtime.install_runtime(self.home, "ensure")
                self.assertEqual(fetch.call_count, 1)

    def test_checkout_installs_optional_dependencies_declared_by_the_selected_sdk(self):
        (self.source / "pyproject.toml").write_text("[project.optional-dependencies]\ncompile=[]\ndecisions=[]\n")
        self.commit("extras")
        self.sync()
        calls = [call.args[0] for call in subprocess.run.call_args_list if call.args[0][:2] == ["uv", "sync"]]
        self.assertEqual(calls[0].count("--extra"), 3)
        self.assertIn("compile", calls[0])
        self.assertIn("decisions", calls[0])

    @unittest.skipUnless(os.name == "nt", "Windows profile ACL inheritance")
    def test_persistent_checkout_inherits_the_profile_access_rules(self):
        active = self.sync()
        checkout = self.home / "releases" / active["directory"]
        protected = subprocess.check_output(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
             "([System.IO.Directory]::GetAccessControl($env:DSH_TEST_CHECKOUT)).AreAccessRulesProtected"],
            env={**os.environ, "DSH_TEST_CHECKOUT": str(checkout)}, text=True,
        )
        self.assertEqual(protected.strip(), "False")

    def test_live_checkouts_survive_housekeeping(self):
        first = self.sync()
        release = self.home / "releases" / first["directory"]
        with runtime.hold_checkout(release), runtime.hold_checkout(release):
            self.commit("second")
            self.sync()
            self.commit("third")
            self.sync()
            self.assertTrue(release.exists())
        self.commit("fourth")
        self.sync()
        self.assertFalse(release.exists())

    def test_another_sync_cannot_start_until_the_lock_is_released(self):
        self.home.mkdir()
        with (self.home / "sync.lock").open("a+b") as lock:
            runtime.lock_sync(lock)
            with self.assertRaisesRegex(RuntimeError, "already syncing"):
                self.sync()
        self.sync()

    def test_rejects_git_options_and_credentials_in_urls(self):
        for repo, branch in [("-u", "main"), ("ext::prog", "main"),
                             ("https://user:password@example.invalid/sdk", "main"),
                             ("https://:password@example.invalid/sdk", "main"), (str(self.source), "--help")]:
            with self.subTest(repo=repo, branch=branch), self.assertRaises(ValueError):
                runtime.source_settings(repo, branch)
