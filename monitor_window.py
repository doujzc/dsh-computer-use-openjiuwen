"""Independent Computer Use monitor. The Tk event loop reads committed records only."""

import json
import queue
import sqlite3
import sys
import threading
import tkinter as tk
from datetime import datetime
from pathlib import Path
from tkinter import ttk

EN = {
    "title": "Computer Use · Operation monitor",
    "session": "Conversation",
    "auto_session": "Auto",
    "all": "All",
    "main": "Main agent",
    "dec": "Decisions",
    "action": "Operation",
    "actor": "Actor",
    "time": "Time",
    "state": "Status",
    "refresh": "Refresh",
    "earlier": "Earlier calls",
    "follow": "Follow latest",
    "jump": "Back to latest",
    "empty": "Waiting for Computer Use operations",
    "records": "records",
    "live": "Live",
    "details": "Operation details",
    "code": "Submitted code",
    "evidence": "Result",
    "choice": "Model choice",
    "duration": "Duration",
    "call": "Computer Use call",
    "history": "Historical tool call",
    "parent": "Delegated task",
    "preparing": "Preparing",
    "running": "Running",
    "selected": "Selected",
    "dispatched": "Dispatched",
    "verified": "Verified",
    "read_ok": "Read",
    "returned": "Returned",
    "failed": "Failed",
    "completed": "Completed",
    "not_started": "Not started",
    "unknown": "Outcome unknown",
    "not_dispatched": "Not dispatched",
    "handoff": "Handed back",
    "interrupted": "Interrupted",
    "line": "Line",
    "post_read": "Read after input",
}
ZH = {
    "title": "Computer Use · 操作监控台",
    "session": "会话",
    "auto_session": "自动",
    "all": "全部",
    "main": "主 Agent",
    "dec": "Decisions",
    "action": "操作",
    "actor": "执行者",
    "time": "时间",
    "state": "状态",
    "refresh": "刷新",
    "earlier": "加载更早记录",
    "follow": "跟随最新",
    "jump": "回到最新",
    "empty": "等待 Computer Use 操作",
    "records": "条记录",
    "live": "实时连接",
    "details": "操作详情",
    "code": "原始代码",
    "evidence": "回执",
    "choice": "模型选择",
    "duration": "耗时",
    "call": "Computer Use 调用",
    "history": "历史工具调用",
    "parent": "所属委托",
    "preparing": "准备中",
    "running": "进行中",
    "selected": "已选择",
    "dispatched": "已派发",
    "verified": "已验证",
    "read_ok": "已读取",
    "returned": "已返回",
    "failed": "失败",
    "completed": "已完成",
    "not_started": "未开始",
    "unknown": "结果未知",
    "not_dispatched": "未派发",
    "handoff": "已交还",
    "interrupted": "已中断",
    "line": "行",
    "post_read": "写后读取",
    "app": "定位应用",
    "element": "定位元素",
    "list_windows": "列出窗口",
    "list_apps": "列出应用",
    "read": "读取",
    "read_text": "读取文字",
    "click": "点击",
    "scroll": "滚动",
    "drag": "拖动",
    "begin_drag": "开始拖动",
    "move_to": "移动",
    "release": "释放",
    "type_text": "输入文字",
    "paste": "粘贴",
    "press_key": "按键",
    "focus": "聚焦",
    "open_menu": "打开菜单",
    "perform_action": "执行元素操作",
    "reopen": "重新打开",
    "close_window": "关闭窗口",
    "delegate": "委托",
    "read_details": "读取详情",
}


class History:
    def __init__(self, path):
        self.db = sqlite3.connect(Path(path).resolve().as_uri() + "?mode=ro", uri=True, timeout=0.2)
        self.db.row_factory = sqlite3.Row

    def sessions(self):
        return self.db.execute("""SELECT s.session,coalesce(t.title,c.title) AS title FROM
            (SELECT DISTINCT session FROM calls) s JOIN calls c ON c.rowid=(
            SELECT rowid FROM calls WHERE session=s.session ORDER BY started DESC,rowid DESC LIMIT 1)
            LEFT JOIN titles t ON t.session=s.session ORDER BY c.started DESC,c.rowid DESC""").fetchall()

    def latest_live_call(self):
        row = self.db.execute(
            "SELECT id FROM calls WHERE pid IS NOT NULL ORDER BY started DESC,rowid DESC LIMIT 1"
        ).fetchone()
        return row["id"] if row else None

    def rows(self, session, actor, limit, oldest=None):
        if oldest:
            held = self.db.execute(
                """SELECT count(*) FROM calls WHERE session=?
                AND started >= (SELECT started FROM calls WHERE id=?)""",
                (session, oldest),
            ).fetchone()[0]
            limit = max(limit, held)
        condition = (
            "AND EXISTS (SELECT 1 FROM operations WHERE call_id=c.id AND actor='dec')" if actor == "dec" else ""
        )
        records = self.db.execute(
            f"""WITH recent AS (SELECT c.*,rowid AS seq FROM calls c WHERE session=?
            {condition} ORDER BY started DESC,rowid DESC LIMIT ?)
            SELECT c.id,c.title,c.started,c.state,c.ended,c.pid,o.id AS oid,o.parent,o.actor,o.method,
            o.target,o.started AS op_started,o.state AS op_state FROM recent c LEFT JOIN operations o ON o.call_id=c.id
            ORDER BY c.started,c.seq,o.started,o.rowid""",
            (session, limit + 1),
        )
        groups = {}
        for row in records:
            groups.setdefault(row["id"], []).append(row)
        more = len(groups) > limit
        if more:
            del groups[next(iter(groups))]
        result = []
        for operations in groups.values():
            c = operations[0]
            for op in operations:
                if not op["oid"] or actor not in ("all", op["actor"]):
                    continue
                state = op["op_state"]
                if state == "running" and c["ended"] is not None:
                    state = "unknown"
                result.append(
                    (
                        op["oid"],
                        op["parent"] if actor == "all" else None,
                        op["actor"],
                        op["method"],
                        op["target"],
                        op["op_started"],
                        state,
                        c["id"],
                    )
                )
            if actor != "dec" and (not c["oid"] or c["state"] in ("failed", "unknown", "not_started")):
                result.append(
                    (
                        c["id"],
                        None,
                        "main",
                        "call" if c["pid"] else "history",
                        c["title"],
                        (c["ended"] if c["oid"] else None) or c["started"],
                        c["state"],
                        c["id"],
                    )
                )
        return result, more

    def detail(self, record, call):
        c = self.db.execute("SELECT code,detail,started,ended FROM calls WHERE id=?", (call,)).fetchone()
        op = self.db.execute(
            """SELECT o.*,p.target AS parent_title FROM operations o
            LEFT JOIN operations p ON p.id=o.parent WHERE o.id=?""",
            (record,),
        ).fetchone()
        return c, op


class Window:
    def __init__(self, root, history, language):
        self.root, self.history = root, history
        self.words = ZH if language == "zh" else EN
        self.selected_session = self.pinned_session = None
        self.opened_session = self.live_call_at_open = None
        self.limit, self.version, self.rows = 60, None, {}
        self.view_key = None
        self.session_ids, self.messages = [], queue.SimpleQueue()
        self.unseen = set()
        self.actor = tk.StringVar(root, value="all")
        self.follow = tk.BooleanVar(root, value=True)
        root.title(self.t("title"))
        root.geometry("870x520")
        root.minsize(560, 340)
        root.columnconfigure(0, weight=1)
        root.rowconfigure(1, weight=1)
        toolbar = ttk.Frame(root, padding=(12, 9))
        toolbar.grid(sticky="ew")
        toolbar.columnconfigure(1, weight=1)
        ttk.Label(toolbar, text=self.t("session")).grid(row=0, column=0, padx=(0, 6))
        self.combo = ttk.Combobox(toolbar, state="readonly", width=29)
        self.combo.grid(row=0, column=1, sticky="ew", padx=(0, 10))
        self.combo.bind("<<ComboboxSelected>>", self.change_session)
        for column, who in enumerate(("all", "main", "dec"), 2):
            ttk.Radiobutton(
                toolbar,
                text=self.t(who),
                variable=self.actor,
                value=who,
                command=lambda: self.refresh(force=True),
            ).grid(row=0, column=column, padx=2)
        ttk.Button(toolbar, text=self.t("refresh"), command=lambda: self.refresh(force=True)).grid(
            row=0, column=5, padx=(8, 0)
        )
        self.pane = ttk.Panedwindow(root, orient="vertical")
        self.pane.grid(row=1, column=0, sticky="nsew")
        listing = ttk.Frame(self.pane)
        self.pane.add(listing, weight=1)
        listing.columnconfigure(0, weight=1)
        listing.rowconfigure(0, weight=1)
        self.tree = ttk.Treeview(listing, columns=("actor", "time", "state"), selectmode="browse")
        for col, title, width in (
            ("#0", "action", 325),
            ("actor", "actor", 92),
            ("time", "time", 136),
            ("state", "state", 100),
        ):
            self.tree.heading(col, text=self.t(title), anchor="w")
            self.tree.column(col, width=width, minwidth=66, stretch=col == "#0")
        self.tree.grid(row=0, column=0, sticky="nsew")
        scrollbar = ttk.Scrollbar(listing, orient="vertical", command=self.scroll)
        scrollbar.grid(row=0, column=1, sticky="ns")
        self.tree.configure(yscrollcommand=scrollbar.set)
        for event in ("<MouseWheel>", "<Button-4>", "<Prior>", "<Up>", "<Home>"):
            self.tree.bind(event, self.scroll_event, add=True)
        self.tree.bind("<<TreeviewSelect>>", self.show_detail)
        self.tree.bind("<ButtonPress-1>", self.inspect_row, add=True)
        self.detail_frame = ttk.LabelFrame(self.pane, text=self.t("details"), padding=(8, 4))
        self.detail = tk.Text(
            self.detail_frame,
            height=6,
            wrap="word",
            borderwidth=0,
            highlightthickness=0,
            font="TkFixedFont",
            state="disabled",
        )
        self.detail.pack(fill="both", expand=True)
        self.last_detail = ""
        footer = ttk.Frame(root, padding=(10, 5))
        footer.grid(row=2, column=0, sticky="ew")
        footer.columnconfigure(1, weight=1)
        self.more = ttk.Button(footer, text=self.t("earlier"), command=self.earlier)
        self.more.grid(row=0, column=0)
        self.status = ttk.Label(footer)
        self.status.grid(row=0, column=1, sticky="w", padx=8)
        self.jump = ttk.Button(footer, command=self.go_latest)
        self.jump.grid(row=0, column=2)
        self.jump.grid_remove()
        ttk.Checkbutton(footer, text=self.t("follow"), variable=self.follow, command=self.toggle_follow).grid(
            row=0, column=3
        )

    def t(self, key):
        return self.words.get(key, key.replace("_", " ").capitalize())

    def show(self, session=None):
        if session:
            self.pinned_session = None
            self.opened_session = session
            self.live_call_at_open = self.history.latest_live_call()
            self.follow.set(True)
            self.limit = 60
        self.refresh(force=True)
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()

    def change_session(self, _event=None):
        self.pinned_session = self.session_ids[self.combo.current()]
        self.opened_session = None
        self.limit = 60
        self.follow.set(True)
        self.unseen.clear()
        self.refresh(force=True)

    def scroll_event(self, event):
        if (
            getattr(event, "delta", 0) > 0
            or getattr(event, "num", None) == 4
            or getattr(event, "keysym", "") in ("Prior", "Up", "Home")
        ):
            self.follow.set(False)

    def scroll(self, *args):
        self.follow.set(False)
        self.tree.yview(*args)

    def inspect_row(self, event):
        if self.tree.identify_row(event.y):
            self.follow.set(False)

    def earlier(self):
        self.limit += 60
        self.follow.set(False)
        self.refresh(force=True)

    def toggle_follow(self):
        if self.follow.get():
            self.go_latest()

    def go_latest(self):
        self.follow.set(True)
        self.unseen.clear()
        self.jump.grid_remove()
        self.refresh(force=True)

    def visible_ids(self, parent=""):
        for item in self.tree.get_children(parent):
            yield item
            if self.tree.item(item, "open"):
                yield from self.visible_ids(item)

    def refresh(self, *, force=False):
        version = self.history.db.execute("PRAGMA data_version").fetchone()[0]
        if not force and self.version == version:
            return
        sessions = self.history.sessions()
        labels = {s["session"]: f"{s['title'] or s['session']}  ·  {s['session'][-8:]}" for s in sessions}
        newest = next(iter(labels), None)
        if self.pinned_session:
            self.selected_session = self.pinned_session
        elif self.follow.get() or self.selected_session is None:
            if self.opened_session and self.live_call_at_open != self.history.latest_live_call():
                self.opened_session = None
            self.selected_session = self.opened_session or newest
        if self.selected_session and self.selected_session not in labels:
            labels[self.selected_session] = self.selected_session
        auto = self.t("auto_session")
        if not self.pinned_session and self.selected_session:
            auto += " · " + labels[self.selected_session]
        self.session_ids = [None, *labels]
        self.combo["values"] = [auto, *labels.values()]
        self.combo.current(self.session_ids.index(self.pinned_session))
        view_key = (self.selected_session, self.actor.get())
        if self.view_key != view_key:
            self.unseen.clear()
            self.jump.grid_remove()
        holding = self.view_key == view_key and not self.follow.get() and bool(self.rows)
        self.view_key = view_key
        oldest = next(iter(self.rows.values()))[-1] if holding else None
        rows, more = self.history.rows(self.selected_session, self.actor.get(), self.limit, oldest)
        latest = {r[0]: r for r in rows}
        old_order = list(self.visible_ids()) if holding else []
        anchor = (
            old_order[min(len(old_order) - 1, round(self.tree.yview()[0] * len(old_order)))]
            if old_order
            else None
        )
        for k in self.rows.keys() - latest.keys():
            if self.tree.exists(k):
                self.tree.delete(k)
        for key, parent, who, method, target, started, state, call in rows:
            par = parent if parent in latest and self.tree.exists(parent) else ""
            stamp = datetime.fromtimestamp(started / 1000).strftime("%m-%d %H:%M:%S")
            action = self.t(method) + ((" · " + target) if target else "")
            values = (self.t(who), stamp, self.t("read_ok" if state == "read" else state))
            if self.tree.exists(key):
                if self.rows.get(key) != latest[key]:
                    self.tree.item(key, text=action, values=values)
                if self.tree.parent(key) != par:
                    self.tree.move(key, par, "end")
            else:
                self.tree.insert(par, "end", iid=key, text=action, values=values, open=True)
        # New historical records may precede already-rendered rows.
        if force or latest.keys() != self.rows.keys():
            children = {}
            for key, parent, *_ in rows:
                children.setdefault(parent if parent in latest else "", []).append(key)
            for parent, keys in children.items():
                if tuple(keys) != self.tree.get_children(parent):
                    self.tree.set_children(parent, *keys)
        if not force and holding:
            self.unseen.update(k for k, v in latest.items() if self.rows.get(k) != v)
        self.rows, self.version = latest, version
        if self.follow.get():
            self.tree.yview_moveto(1)
        else:
            if anchor in latest:
                order = list(self.visible_ids())
                if anchor in order:
                    self.tree.yview_moveto(order.index(anchor) / len(order))
            if self.unseen:
                self.jump.configure(text=f"{self.t('jump')} ({len(self.unseen)})")
                self.jump.grid()
            elif (
                newest
                and not self.pinned_session
                and not self.opened_session
                and newest != self.selected_session
            ):
                self.jump.configure(text=self.t("jump"))
                self.jump.grid()
        self.more.state(["!disabled"] if more else ["disabled"])
        self.status.configure(
            text=f"{self.t('live')} · {len(rows)} {self.t('records')}" if rows else self.t("empty")
        )
        self.show_detail()

    def show_detail(self, _event=None):
        selection = self.tree.selection()
        if not selection or selection[0] not in self.rows:
            if str(self.detail_frame) in map(str, self.pane.panes()):
                self.pane.forget(self.detail_frame)
            return
        record = self.rows[selection[0]]
        c, op = self.history.detail(record[0], record[-1])
        lines = []
        if op:
            for key, column in (("parent", "parent_title"), ("choice", "choice"), ("evidence", "detail")):
                if op[column]:
                    lines.append(f"{self.t(key)}  {op[column]}")
            if op["ended"]:
                lines.append(f"{self.t('duration')}  {max(0, op['ended'] - op['started'])} ms")
        elif c and c["detail"]:
            lines.append(f"{self.t('evidence')}  {c['detail']}")
        if c and c["code"]:
            line = f" · {self.t('line')} {op['line']}" if op and op["line"] else ""
            lines.extend([self.t("code") + line, c["code"]])
        content = "\n".join(lines)
        if str(self.detail_frame) not in map(str, self.pane.panes()):
            self.pane.add(self.detail_frame, weight=0)
        if self.last_detail != content:
            self.detail.configure(state="normal")
            self.detail.delete("1.0", "end")
            self.detail.insert("1.0", content)
            self.detail.configure(state="disabled")
            self.last_detail = content

    def tick(self):
        try:
            while not self.messages.empty():
                message = self.messages.get_nowait()
                if message is None:
                    self.root.destroy()
                    return
                if message.get("show"):
                    self.show(message.get("session"))
                    self.root.update_idletasks()
                    print("shown", message["id"], flush=True)
            self.refresh()
        except sqlite3.Error as e:
            self.status.configure(text=str(e))
        self.root.after(250, self.tick)


def main(path, language):
    sys.stdin.reconfigure(encoding="utf-8")
    root = tk.Tk()
    root.withdraw()
    history = History(path)
    view = Window(root, history, language)

    def reader():
        try:
            for line in sys.stdin:
                view.messages.put(json.loads(line))
        finally:
            view.messages.put(None)

    threading.Thread(target=reader, daemon=True).start()
    root.after(0, view.tick)
    print("ready", flush=True)
    try:
        root.mainloop()
    finally:
        history.db.close()


if __name__ == "__main__":
    main(*sys.argv[1:])
