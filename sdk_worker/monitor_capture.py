"""Passive recording at the public SDK boundary of this plugin's MCP worker."""

import atexit
import queue
import sqlite3
import sys
import threading
import time
from collections.abc import Mapping
from contextvars import ContextVar
from functools import wraps
from inspect import signature
from pathlib import Path
from uuid import uuid4
from weakref import WeakKeyDictionary

_delegate = ContextVar("monitor_delegate", default=None)
_inside = ContextVar("monitor_operation", default=None)
_target = ContextVar("monitor_target", default=None)
_reads = {"read", "read_text", "read_details", "list_apps", "list_windows", "app", "element"}
_methods = _reads | {
    "click",
    "scroll",
    "drag",
    "begin_drag",
    "move_to",
    "release",
    "type_text",
    "paste",
    "press_key",
    "focus",
    "open_menu",
    "perform_action",
    "reopen",
    "close_window",
    "delegate",
}
_aliases = {
    "insert": "type_text",
    "replace": "type_text",
    "replace_bound": "type_text",
    "paste_replace": "paste",
    "key": "press_key",
    "region_window_key": "press_key",
    "click_again": "click",
    "double_click": "click",
    "children": "read",
    "inspect": "read",
    "read_window": "read",
}
_insert = """INSERT INTO operations(id,call_id,parent,actor,method,target,state,started,line,choice)
 VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,method=excluded.method,
 target=coalesce(nullif(excluded.target,''),operations.target),line=coalesce(excluded.line,operations.line)"""
_finish = "UPDATE operations SET state=?,detail=?,ended=? WHERE id=?"


def millis():
    return time.time_ns() // 1_000_000


def field(value, name, default=None):
    return value.get(name, default) if isinstance(value, Mapping) else getattr(value, name, default)


def label(value):
    return str(value)[:500] if type(value) in (int, float, str) else ""


def safely(fn, *args):
    try:
        return fn(*args)
    except Exception:  # noqa: BLE001 - observer errors must never change a tool call
        return None


class Writer:
    def __init__(self, path, owner):
        self.path, self.owner = path, owner
        self.queue = queue.SimpleQueue()
        self.lock = threading.Lock()
        self.ids = {}
        self.thread = None
        self.disabled = False
        self.targets = WeakKeyDictionary()

    def call(self):
        context = getattr(sys.modules.get("__main__"), "_runs", None)
        run = context.get() if context else None
        if not run or not run.get("active") or run.get("phase") != "code":
            return None
        number = run["id"]
        with self.lock:
            if number not in self.ids:
                db = sqlite3.connect(Path(self.path).resolve().as_uri() + "?mode=ro", uri=True, timeout=0.05)
                try:
                    row = db.execute("SELECT id FROM calls WHERE worker=?", (self.owner,)).fetchone()
                finally:
                    db.close()
                if len(self.ids) >= 32:
                    self.ids.pop(next(iter(self.ids)))
                self.ids[number] = row[0] if row else None
            return self.ids[number]

    def emit(self, sql, *values):
        with self.lock:
            if self.disabled:
                return
            if self.thread is None:
                self.thread = threading.Thread(target=self.write, name="computer-use monitor", daemon=True)
                self.thread.start()
            self.queue.put((sql, values))

    def write(self):
        db = None
        try:
            db = sqlite3.connect(self.path, timeout=3)
            while (item := self.queue.get()) is not None:
                with db:
                    db.execute(*item)
                    while not self.queue.empty():
                        item = self.queue.get()
                        if item is None:
                            return
                        db.execute(*item)
        except (OSError, sqlite3.Error) as e:
            with self.lock:
                self.disabled = True
                self.queue = queue.SimpleQueue()
            print(f"Computer Use monitor storage unavailable: {type(e).__name__}", file=sys.stderr)
        finally:
            if db is not None:
                db.close()

    def close(self):
        with self.lock:
            if self.disabled:
                return
            self.disabled = True
            if self.thread:
                self.queue.put(None)
        if self.thread:
            self.thread.join(timeout=2)


def source_line():
    frame = sys._getframe(1)
    while frame:
        if frame.f_code.co_filename == "computer-use-agent.py":
            return frame.f_lineno
        frame = frame.f_back
    return None


def coordinates(value):
    if type(value) in (tuple, list) and len(value) == 2 and all(type(n) in (int, float) for n in value):
        return f"({value[0]}, {value[1]})"
    return ""


def handle_label(writer, obj):
    if obj is None:
        return ""
    known = safely(writer.targets.get, obj)
    if known:
        return known
    values = getattr(obj, "__dict__", {})
    snapshot = values.get("_snapshot") or {}
    owner = values.get("_owner")
    app = label(field(getattr(owner or obj, "_instance", None), "selector"))
    detail = (
        label(field(values.get("_element"), "label"))
        or label(field(snapshot, "name"))
        or label(field(field(snapshot, "source"), "ref"))
        or coordinates(values.get("_point"))
    )
    return " · ".join(filter(None, (app, detail)))


def target_label(writer, instance, method, args, kwargs):
    owner = handle_label(writer, instance)
    selector = {
        "delegate": "instruction",
        "element": "target",
        "app": "selector",
        "press_key": "key",
        "perform_action": "action",
        "scroll": "direction",
        "close_window": "window",
    }.get(method)
    arg = args[0] if args else kwargs.get(selector)
    detail = label(arg) if selector else ""
    if method == "element" and type(arg) is dict:
        detail = " ".join(filter(None, (label(arg.get("role")), label(arg.get("name")))))
    point = kwargs.get("at", kwargs.get("target"))
    pieces = [owner, detail or label(kwargs.get("app_name") or kwargs.get("window_title"))]
    if point is not None:
        pieces.append(coordinates(point) or handle_label(writer, point))
    if method in {"drag", "begin_drag", "move_to"}:
        for p in args or [kwargs.get(k) for k in ("start", "end")]:
            pieces.append(coordinates(p) or handle_label(writer, p))
    if kwargs.get("window") is not None and method != "close_window":
        pieces.append("window " + label(kwargs["window"]))
    return " · ".join(dict.fromkeys(p for p in pieces if p))


def canonical(op):
    return "scroll" if op.startswith("scroll_") else _aliases.get(op, op)


def report(writer, oid, call, parent, actor, method, target, result, error, early):
    stage = field(error, "result") if error else result
    receipt = field(error, "action_receipt") if error else result
    if field(receipt, "status") not in ("dispatched", "verified") and early:
        receipt = early
    state = field(receipt, "status")
    if method == "delegate" and field(stage, "status") in {"completed", "handoff", "interrupted"}:
        state, detail = field(stage, "status"), field(stage, "detail")
    elif state in {"dispatched", "verified"}:
        detail = field(receipt, "detail", "")
    elif error:
        effect = field(error, "effect")
        state = "unknown" if effect in ("possible", "partial") else "failed"
        if effect == "none" and method not in _reads:
            state = "not_dispatched"
        detail = field(error, "detail") or str(error)
    else:
        state = "read" if method in _reads - {"app", "element"} else "returned"
        detail = ""
    if state in {"dispatched", "verified"} and (actual_target := label(field(receipt, "target"))):
        writer.emit("UPDATE operations SET target=? WHERE id=? AND coalesce(target,'')=''", actual_target, oid)
    writer.emit(_finish, state, label(detail), millis(), oid)
    outcome = error if error else result
    post_error = field(outcome, "observation_error")
    if state in {"dispatched", "verified"} and (
        post_error or field(outcome, "observation_status") == "unavailable"
    ):
        child = uuid4().hex
        writer.emit(_insert, child, call, parent, actor, "post_read", target, "failed", millis(), None, None)
        writer.emit(
            _finish,
            "failed",
            label(field(post_error, "detail") or post_error) or "unavailable",
            millis(),
            child,
        )


def selection(writer, op, key, caption):
    group = _delegate.get()
    method = canonical(op)
    if not group or method not in _methods or not key or key == "none":
        return
    previous = group.get("choice")
    if previous and previous[0] == key and canonical(previous[1]) == method:
        return
    oid = uuid4().hex
    group["choice"] = (key, op, oid)
    caption = label(caption) or key
    writer.emit(
        _insert,
        oid,
        group["call"],
        group["id"],
        "dec",
        method,
        caption,
        "selected",
        millis(),
        None,
        op + " → " + caption,
    )


def consume(group, key, op):
    if group and group.get("choice"):
        origin, choice, oid = group["choice"]
        # The SDK uses paste when a selected text replacement contains multiple lines.
        if origin == key and (
            canonical(choice) == canonical(op) or (choice == "replace" and op == "paste_replace")
        ):
            del group["choice"]
            return oid
    return None


def observed(writer, original, instance, args, kwargs, call, method, target, selected=None):
    group = _delegate.get()
    parent, actor = (group["id"], "dec") if group else (None, "main")
    oid = selected or uuid4().hex
    safely(
        writer.emit, _insert, oid, call, parent, actor, method, target, "running", millis(), source_line(), None
    )
    is_delegate = method == "delegate"
    active = {"id": oid, "call": call}
    token = _delegate.set(active) if is_delegate else _inside.set(active)
    try:
        result = original(instance, *args, **kwargs)
    except BaseException as error:
        safely(report, writer, oid, call, parent, actor, method, target, None, error, active.get("receipt"))
        raise
    else:
        if method in ("app", "element") and target:
            safely(writer.targets.__setitem__, result, target)
        safely(report, writer, oid, call, parent, actor, method, target, result, None, active.get("receipt"))
        return result
    finally:
        (_delegate if is_delegate else _inside).reset(token)


def wrap_public(writer, method, original):
    @wraps(original)
    def observe(instance, *args, **kwargs):
        call = None if _inside.get() else safely(writer.call)
        if not call:
            return original(instance, *args, **kwargs)
        target = safely(target_label, writer, instance, method, args, kwargs) or ""
        selected = None
        if method in {"read", "read_text"}:
            group = _delegate.get()
            if _target.get():
                selected = consume(group, _target.get().key, "read")
            elif group and (window := group.get("window")) and kwargs.get("window") == window[1]:
                selected = consume(group, window[0], "read")
        return observed(writer, original, instance, args, kwargs, call, method, target, selected)

    return observe


def install_decisions(writer, harness):
    stage = harness.Stage
    original_diagnostic, original_dispatch = harness.diagnostic, stage.dispatch
    original_operate, original_select = stage.operate, stage.select_step
    original_receipt = stage.on_receipt

    @wraps(original_receipt)
    def on_receipt(instance, receipt):
        result = original_receipt(instance, receipt)
        active = _inside.get()
        status = safely(field, receipt, "status")
        if active and status in ("dispatched", "verified"):
            active["receipt"] = receipt
            safely(
                writer.emit,
                "UPDATE operations SET state=?,detail=? WHERE id=?",
                status,
                label(safely(field, receipt, "detail")),
                active["id"],
            )
        return result

    @wraps(original_diagnostic)
    def diagnostic(event, *args, **kwargs):
        result = original_diagnostic(event, *args, **kwargs)
        if _delegate.get():
            if event.get("kind") == "stage_step":
                op, key = event.get("operation"), event.get("target")
                if isinstance(op, str) and isinstance(key, str):
                    safely(selection, writer, op, key, event.get("targets", {}).get(key))
            elif event.get("kind") == "stage_decision" and event.get("node") == "action" and _target.get():
                target = _target.get()
                safely(selection, writer, event["selected"], target.key, target.label)
        return result

    @wraps(original_dispatch)
    def dispatch(instance, target, element, op, args):
        group = _delegate.get()
        if not group:
            return original_dispatch(instance, target, element, op, args)
        return observed(
            writer,
            original_dispatch,
            instance,
            (target, element, op, args),
            {},
            group["call"],
            canonical(op),
            label(target.label),
            consume(group, target.key, op),
        )

    @wraps(original_operate)
    async def operate(instance, target, *args, **kwargs):
        bound = _target.set(target)
        try:
            return await original_operate(instance, target, *args, **kwargs)
        except Exception as error:
            group = _delegate.get()
            choice = group.get("choice") if group else None
            if choice and choice[0] == target.key and field(error, "effect") == "none":
                safely(
                    writer.emit, _finish, "not_dispatched", label(field(error, "detail")), millis(), choice[2]
                )
                group.pop("choice", None)
            raise
        finally:
            _target.reset(bound)

    @wraps(original_select)
    async def select_step(instance, *args, **kwargs):
        if group := _delegate.get():
            group.pop("choice", None)
            group.pop("window", None)
        selected = await original_select(instance, *args, **kwargs)
        if group and isinstance(selected, tuple) and len(selected) == 2:
            key, op = selected
            if op == "read_window" and key in instance.window_views:
                group["window"] = (key, instance.window_views[key].ref)
            if (
                isinstance(op, str)
                and not group.get("choice")
                and (item := next((i for i in instance.items if i.key == key), None))
            ):
                safely(selection, writer, op, key, item.label)
        return selected

    harness.diagnostic, stage.dispatch, stage.operate, stage.select_step = (
        diagnostic,
        dispatch,
        operate,
        select_step,
    )
    stage.on_receipt = on_receipt
    if read_value := getattr(stage, "read_value", None):

        @wraps(read_value)
        async def retain(instance, target):
            evidence = await read_value(instance, target)
            # A retained value can satisfy the choice without another desktop read.
            if oid := consume(_delegate.get(), target.key, "read"):
                safely(writer.emit, _finish, "read", label(evidence), millis(), oid)
            return evidence

        stage.read_value = retain


def install(path, owner):
    import computer_use as sdk

    writer = Writer(path, owner)
    atexit.register(writer.close)
    for name in ("Computer", "App", "Element", "VisualElement", "Observation", "ObservedFrame", "DragGesture"):
        cls = getattr(sdk, name, None)
        if not isinstance(cls, type):
            continue
        for method, original in list(vars(cls).items()):
            if method in _methods and callable(original):
                setattr(cls, method, wrap_public(writer, method, original))
    if hasattr(sdk.App, "delegate"):
        try:
            from computer_use.decisions import harness

            if tuple(signature(harness.Stage.dispatch).parameters) == (
                "self",
                "target",
                "element",
                "op",
                "args",
            ):
                install_decisions(writer, harness)
        except (ImportError, AttributeError, TypeError, ValueError):
            pass  # The public SDK operations can still be recorded on an older revision.
