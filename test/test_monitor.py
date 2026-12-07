import asyncio
import os
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextvars import ContextVar
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from monitor_window import History, Window, tk
from sdk_worker import monitor_capture as capture

SCHEMA = Path(__file__).resolve().parents[1] / "monitor.sql"


class Records(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "monitor.sqlite3"
        self.db = sqlite3.connect(self.path)
        self.db.row_factory = sqlite3.Row
        self.addCleanup(self.db.close)
        self.db.executescript(SCHEMA.read_text())
        self.db.execute(
            "INSERT INTO calls(id,session,title,code,started,state,pid,worker) VALUES(?,?,?,?,?,?,?,?)",
            ("c", "chat", "Example", "app.delegate(task)", 1, "running", 1, "w"),
        )
        self.db.commit()
        self.writer = capture.Writer(self.path, "w")
        self.addCleanup(self.writer.close)
        self.history = History(self.path)
        self.addCleanup(self.history.db.close)

    def test_select_dispatch_and_real_retry_keep_one_row_per_actual_action(self):
        effects = []
        writer = self.writer

        class Stage:
            items = (SimpleNamespace(key="k", label="Sample"),)

            def dispatch(self, target, element, op, args):
                effects.append(op)
                receipt = {"status": "dispatched", "detail": "sent once"}
                self.on_receipt(receipt)
                return receipt

            def on_receipt(self, receipt):
                pass

            async def select_step(self):
                return "k", "click"

            async def operate(self, target):
                return self.dispatch(target, None, "click", {})

        harness = SimpleNamespace(Stage=Stage, diagnostic=lambda event: None)
        capture.install_decisions(writer, harness)
        target = Stage.items[0]

        async def run_decisions():
            stage = Stage()
            # Selection without entering dispatch remains a choice, even if the next action uses the same target.
            await stage.select_step()
            for _ in range(2):
                await stage.select_step()
                await stage.operate(target)

        def delegate(app):
            asyncio.run(run_decisions())
            return {"status": "handoff", "detail": "done"}

        self.assertEqual(
            capture.observed(writer, delegate, object(), (), {}, "c", "delegate", "Task")["status"], "handoff"
        )
        writer.close()
        rows, _ = self.history.rows("chat", "all", 10)
        self.assertEqual(
            [(r[2], r[3], r[6]) for r in rows],
            [
                ("main", "delegate", "handoff"),
                ("dec", "click", "selected"),
                ("dec", "click", "dispatched"),
                ("dec", "click", "dispatched"),
            ],
        )
        self.assertEqual([r[1] for r in rows[1:]], [rows[0][0]] * 3)
        self.assertEqual(effects, ["click", "click"])
        self.assertEqual(len(self.history.rows("chat", "main", 10)[0]), 1)
        details = self.history.detail(rows[-1][0], "c")[1]
        self.assertEqual((details["choice"], details["detail"]), ("click → Sample", "sent once"))

    def test_input_receipt_survives_unavailable_post_read_and_storage_never_replays(self):
        class SuffixError(Exception):
            def __init__(self):
                super().__init__("post-read failed")
                self.action_receipt = {"status": "dispatched", "detail": "sent", "target": "A1"}
                self.observation_error = {"detail": "window read timed out"}

        seen = []

        def click(instance):
            seen.append(1)
            raise SuffixError()

        with self.assertRaises(SuffixError):
            capture.observed(self.writer, click, object(), (), {}, "c", "click", "")
        self.writer.close()
        result = self.history.rows("chat", "all", 10)[0]
        self.assertEqual([(r[3], r[6]) for r in result], [("click", "dispatched"), ("post_read", "failed")])
        self.assertEqual(result[0][4], "A1")
        self.assertEqual(seen, [1])
        self.assertEqual(self.history.detail(result[1][0], "c")[1]["detail"], "window read timed out")

    def test_read_is_attributed_only_to_assigned_worker_and_active_tool_code(self):
        run = ContextVar("test_run", default=None)
        with patch.object(sys.modules["__main__"], "_runs", run, create=True):
            self.assertIsNone(self.writer.call())
            run.set({"active": True, "id": 1, "phase": "code"})
            self.assertEqual(self.writer.call(), "c")
            self.assertIsNone(capture.Writer(self.path, "other-worker").call())
            run.set({"active": True, "id": 1, "phase": "cleanup"})
            self.assertIsNone(self.writer.call())
            run.set({"active": False, "id": 1, "phase": "code"})
            self.assertIsNone(self.writer.call())

    def test_worker_startup_records_public_calls_and_does_not_instrument_child_programs(self):
        folder = self.path.parent
        mcp = folder / "computer_use_mcp"
        mcp.mkdir()
        (mcp / "__init__.py").touch()
        (folder / "computer_use.py").write_text(
            "class App: pass\nclass Computer:\n def list_apps(self): return [123]\n"
        )
        (mcp / "runtime.py").write_text(
            "import os, subprocess, sys\nfrom contextvars import ContextVar\nfrom computer_use import Computer\n"
            "_runs=ContextVar('run', default=None)\ncomputer=Computer()\n"
            "assert computer.list_apps()==[123]\n"
            "_runs.set({'active': True, 'phase': 'code', 'id': 1})\n"
            "assert computer.list_apps()==[123]\n"
            "assert 'DSH_COMPUTER_USE_MONITOR' not in os.environ\n"
            "subprocess.run([sys.executable,'-c',\"import sys; assert 'monitor_capture' not in sys.modules\"],check=True)\n"
        )
        search = os.pathsep.join(map(str, (SCHEMA.parent / "sdk_worker", folder)))
        env = {
            **os.environ,
            "PYTHONPATH": search,
            "DSH_COMPUTER_USE_MONITOR": str(self.path),
            "DSH_OPENJIUWEN_OWNER": "w",
        }
        subprocess.run(
            [sys.executable, "-m", "computer_use_mcp.runtime"], cwd=folder, env=env, check=True, timeout=10
        )
        self.assertEqual(
            [(r[3], r[6]) for r in self.history.rows("chat", "all", 10)[0]], [("list_apps", "read")]
        )

    def test_native_window_refreshes_in_place_and_keeps_history_when_follow_is_off(self):
        root = tk.Tk()
        self.addCleanup(root.destroy)
        window = Window(root, self.history, "zh")
        window.refresh(force=True)
        root.update()
        self.assertIn("c", window.rows)
        window.tree.selection_set("c")
        root.update()
        self.assertIn("app.delegate(task)", window.detail.get("1.0", "end"))
        self.assertIn(str(window.detail_frame), list(map(str, window.pane.panes())))
        window.follow.set(False)
        for i in range(100):
            self.db.execute(
                "INSERT INTO calls(id,session,title,started,state) VALUES(?,?,?,?,?)",
                (f"hist-{i}", "chat", "earlier", 100 + i, "returned"),
            )
        self.db.commit()
        window.refresh()
        self.assertEqual(window.tree.selection(), ("c",))
        self.assertIn("hist-99", window.rows)
        self.assertEqual(len(window.unseen), 100)
        window.go_latest()
        window.refresh(force=True)
        self.assertTrue(window.follow.get())
        self.assertFalse(window.unseen)
        self.assertNotIn("c", window.rows)
        window.actor.set("dec")
        window.refresh(force=True)
        self.assertFalse(window.rows)
        self.assertNotIn(str(window.detail_frame), list(map(str, window.pane.panes())))

    def test_new_live_call_follows_across_chats_and_manual_selection_stays_pinned(self):
        root = tk.Tk()
        self.addCleanup(root.destroy)
        root.withdraw()
        window = Window(root, self.history, "zh")
        window.refresh(force=True)
        self.assertIn("c", window.rows)

        def call(name):
            with self.db:
                self.db.execute(
                    "INSERT INTO calls(id,session,started,state,pid) VALUES(?,?,2,'running',1)", (name, name)
                )
            window.refresh()

        call("second")
        self.assertIn("second", window.rows)
        self.assertNotIn("c", window.rows)
        window.combo.current(window.session_ids.index("chat"))
        window.change_session()
        call("third")
        self.assertIn("c", window.rows)
        window.combo.current(window.session_ids.index(None))
        window.change_session()
        self.assertIn("third", window.rows)
        window.follow.set(False)
        call("fourth")
        self.assertIn("third", window.rows)
        window.go_latest()
        self.assertIn("fourth", window.rows)

    def test_open_from_empty_chat_waits_for_input_and_history_backfill_does_not_replace_it(self):
        root = tk.Tk()
        self.addCleanup(root.destroy)
        window = Window(root, self.history, "zh")
        window.show("fresh")
        self.assertEqual(window.selected_session, "fresh")
        self.assertEqual(window.rows, {})
        with self.db:
            self.db.execute("INSERT INTO calls(id,session,started,state) VALUES('old','other',2,'returned')")
        window.refresh()
        self.assertEqual(window.selected_session, "fresh")
        with self.db:
            self.db.execute("INSERT INTO calls(id,session,started,state,pid) VALUES('a','fresh',3,'running',1)")
        window.refresh()
        self.assertIn("a", window.rows)
        with self.db:
            self.db.execute(
                "INSERT INTO calls(id,session,started,state,pid) VALUES('b','another',4,'running',1)"
            )
        window.refresh()
        self.assertIn("b", window.rows)
