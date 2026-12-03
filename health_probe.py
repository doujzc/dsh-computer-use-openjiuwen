"""Read-only probes executed with a conversation's preloaded Computer."""

import json
import re
import sys
import time
from pathlib import Path


def windows_foreground():
    # Use the foreground window's exact title for the SDK's title-bound App.
    # The native Windows preview labels frames with Process.ProcessName.
    import ctypes
    from ctypes import wintypes

    ui, kernel = ctypes.windll.user32, ctypes.windll.kernel32
    ui.GetForegroundWindow.restype = wintypes.HWND
    window = wintypes.HWND(ui.GetForegroundWindow())
    title = ctypes.create_unicode_buffer(32768)
    if not window or not ui.GetWindowTextW(window, title, len(title)):
        raise RuntimeError("No titled foreground window. Open a window and run the check again.")
    pid = wintypes.DWORD()
    ui.GetWindowThreadProcessId(window, ctypes.byref(pid))
    kernel.OpenProcess.restype = wintypes.HANDLE
    handle = wintypes.HANDLE(kernel.OpenProcess(0x1000, False, pid))  # PROCESS_QUERY_LIMITED_INFORMATION
    if not handle:
        raise ctypes.WinError()
    try:
        executable = ctypes.create_unicode_buffer(32768)
        length = wintypes.DWORD(len(executable))
        if not kernel.QueryFullProcessImageNameW(handle, 0, executable, ctypes.byref(length)):
            raise ctypes.WinError()
        return {"title": title.value, "previewName": Path(executable.value).stem}
    finally:
        kernel.CloseHandle(handle)


def choose_window(computer, preferred):
    if sys.platform == "win32":
        return windows_foreground()
    running = dict.fromkeys(app.display_name for app in computer.list_apps() if app.is_running)
    candidate = None
    start = time.monotonic()
    for name in sorted(running, key=lambda name: name != preferred):
        for window in computer.list_windows(app_name=name).windows:
            target = {"app": window.app_id, "window": window.window_ref, "previewName": name}
            if name == preferred or window.app_is_foreground:
                return target
            if candidate is None:
                candidate = target
        if candidate and time.monotonic() - start >= 1.5:
            break
    if candidate:
        return candidate
    raise RuntimeError("No visible application window. Open a window and run the check again.")


def check(computer, request):
    operation = request["operation"]
    if operation == "connect":
        return "ready"
    if operation == "choose":
        return choose_window(computer, request["preferred"])
    target = request["target"]
    if not target:
        computer.read(view="image", full=True)
        return True
    if "title" in target:
        app, scope = computer.app(window_title=target["title"]), {}
    else:
        app, scope = computer.app(target["app"]), {"window": target["window"]}
    if operation == "screenshot":
        app.read(view="image", full=True, **scope)
        return True
    observation = app.read(view="tree", full=True, **scope)
    # Full reads include numbered native rows, sometimes packed inline. Confirm
    # the number belongs to a captured native element in this very observation.
    matches = re.findall(r"(?:^\s*| \| |: )(\d+) ([a-zA-Z][\w.-]*)", observation.text, re.MULTILINE)
    refs = dict.fromkeys(ref for ref, _ in sorted(matches, key=lambda item: item[1] in ("window", "application")))
    for ref in list(refs)[:16]:
        try:
            page = observation.read_details(element=int(ref), length=1)
            if page.total > 1:
                return int(ref)
        except Exception:
            continue
    return None


if __name__ == "__main__":
    # Decode the bytes actually delivered to the plugin. This process never
    # imports the SDK and has no connection to the desktop or the model.
    import io
    from PIL import Image

    with Image.open(io.BytesIO(sys.stdin.buffer.read()), formats=[sys.argv[1]]) as image:
        image.load()
        sys.stdout.buffer.write(f"{image.width} × {image.height}\n".encode("utf-8"))
