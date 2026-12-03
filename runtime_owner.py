"""Contain one DSH MCP server and its workers. Cleanup can run in a fresh host."""
import ctypes
import os
import re
import runpy
import signal
import struct
import subprocess
import sys
import time
from pathlib import Path
from uuid import UUID


MARK = "DSH_OPENJIUWEN_OWNER"
TICKETS = "session-owners"
WAIT = 4.0


def windows_api():
    from ctypes import wintypes as w

    dll = ctypes.WinDLL("kernel32", use_last_error=True)

    def bind(name, result, *args):
        fn = getattr(dll, name)
        fn.restype, fn.argtypes = result, args
        return fn

    bind("CreateJobObjectW", w.HANDLE, w.LPVOID, w.LPCWSTR)
    bind("OpenJobObjectW", w.HANDLE, w.DWORD, w.BOOL, w.LPCWSTR)
    bind("SetInformationJobObject", w.BOOL, w.HANDLE, ctypes.c_int, w.LPVOID, w.DWORD)
    bind("QueryInformationJobObject", w.BOOL, w.HANDLE, ctypes.c_int, w.LPVOID, w.DWORD, w.LPVOID)
    bind("GetCurrentProcess", w.HANDLE)
    bind("AssignProcessToJobObject", w.BOOL, w.HANDLE, w.HANDLE)
    bind("TerminateJobObject", w.BOOL, w.HANDLE, w.UINT)
    bind("CloseHandle", w.BOOL, w.HANDLE)
    return dll


def checked(value):
    if not value:
        raise ctypes.WinError(ctypes.get_last_error())
    return value


def job_name(token, pid):
    return f"Local\\dsh-openjiuwen-{UUID(token)}-{pid}"


def enter_windows_job(token):
    from ctypes import wintypes as w

    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION, including the platform-sized limits.
    size = ctypes.c_size_t

    class BasicLimits(ctypes.Structure):
        _fields_ = [("process_time", ctypes.c_int64), ("job_time", ctypes.c_int64), ("flags", w.DWORD),
                    ("min_working_set", size), ("max_working_set", size), ("max_processes", w.DWORD),
                    ("affinity", size), ("priority", w.DWORD), ("scheduling", w.DWORD)]

    class ExtendedLimits(ctypes.Structure):
        _fields_ = [("basic", BasicLimits), ("io_counters", ctypes.c_uint64 * 6), ("memory", size * 4)]

    api = windows_api()
    handle = checked(api.CreateJobObjectW(None, job_name(token, os.getpid())))
    if ctypes.get_last_error() == 183:  # ERROR_ALREADY_EXISTS
        api.CloseHandle(handle)
        raise RuntimeError("Duplicate SDK session")
    limits = ExtendedLimits()
    limits.basic.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    checked(api.SetInformationJobObject(handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)))
    checked(api.AssignProcessToJobObject(handle, api.GetCurrentProcess()))
    # This non-inheritable handle stays open until the MCP interpreter exits.


def stop_windows_job(pid, token):
    from ctypes import wintypes as w

    api = windows_api()
    handle = api.OpenJobObjectW(0x0008 | 0x0004, False, job_name(token, pid))  # TERMINATE | QUERY
    if not handle:
        if ctypes.get_last_error() == 2:
            return
        checked(handle)
    try:
        checked(api.TerminateJobObject(handle, 1))

        class Accounting(ctypes.Structure):
            _fields_ = [("times", ctypes.c_int64 * 4), ("faults", w.DWORD), ("total", w.DWORD),
                        ("active", w.DWORD), ("terminated", w.DWORD)]

        def active():
            result = Accounting()
            checked(api.QueryInformationJobObject(handle, 1, ctypes.byref(result), ctypes.sizeof(result), None))
            return result.active

        wait_for_exit(active)
    finally:
        api.CloseHandle(handle)


def processes():
    # No command lines or environments are collected by this inventory.
    out = subprocess.check_output(["/bin/ps", "-axo", "pid=,ppid=,pgid=,uid=,stat="], text=True)
    result = []
    for row in out.splitlines():
        pid, parent, group, uid, state = row.split()
        if int(uid) == os.getuid() and not state.startswith("Z"):
            result.append((int(pid), int(parent), int(group)))
    return result


def darwin_args(pid):
    # KERN_PROCARGS2 contains argc, executable, argv and initial environ.
    data = ctypes.create_string_buffer(os.sysconf("SC_ARG_MAX"))
    length = ctypes.c_size_t(len(data))
    ctl = (ctypes.c_int * 3)(1, 49, pid)
    if ctypes.CDLL(None).sysctl(ctl, 3, data, ctypes.byref(length), None, 0):
        return (), ()
    raw = data.raw[:length.value]
    if len(raw) < 5:
        return (), ()
    argc = struct.unpack_from("=i", raw)[0]
    fields = raw[4:].partition(b"\0")[2].lstrip(b"\0").split(b"\0")
    return fields[:argc], fields[argc:]


def marked(pid, token):
    entry = os.fsencode(MARK + "=" + token)
    if sys.platform == "darwin":
        return entry in darwin_args(pid)[1]
    try:
        return entry in Path(f"/proc/{pid}/environ").read_bytes().split(b"\0")
    except (FileNotFoundError, PermissionError, ProcessLookupError):
        return False


def wait_for_exit(active):
    end = time.monotonic() + WAIT
    while active():
        if time.monotonic() >= end:
            raise RuntimeError("An SDK process is still stopping. Reset again to finish cleanup.")
        time.sleep(0.025)


def stop_group(pgid, token):
    def members():
        return [pid for pid, _, group in processes() if group == pgid]

    # A previous launch or reboot may have recycled this numeric group ID.
    if any(marked(pid, token) for pid in members()):
        try:
            os.killpg(pgid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        wait_for_exit(lambda: any(marked(pid, token) for pid in members()))


def legacy_macos_processes(root):
    """Identify pre-ticket backends from this install's executable, arguments and launch environment."""
    releases = root / "releases"
    if not releases.is_dir():
        return []
    drivers, interpreters, launchers = set(), set(), {}
    for build in releases.iterdir():
        if not re.fullmatch("build-[0-9a-f]{12}", build.name) or build.is_symlink():
            continue
        for output in ("parent", "release"):
            driver = build / "os_adapter/macos/.build" / output / "computer-use-driver"
            drivers.update((os.fsencode(driver), os.fsencode(driver.resolve())))
        venv = build / ".venv/bin"
        python = venv / "python"
        if python.is_file():
            interpreters.add(os.fsencode(python.resolve()))
            launchers[os.fsencode(python)] = os.fsencode(venv / "computer-use-mcp")
    if not drivers:
        return []
    image_path = ctypes.CDLL("/usr/lib/libproc.dylib").proc_pidpath
    servers, native = set(), []
    images = drivers | interpreters
    for pid, parent, _ in processes():
        image = ctypes.create_string_buffer(4096)
        if image_path(pid, image, len(image)) <= 0 or image.value not in images:
            continue
        argv, env = darwin_args(pid)
        if (b"COMPUTER_USE_PREVIEW_LOCAL_MEDIA=1" not in env or b"COMPUTER_USE_MACOS_DRIVER=parent" not in env
                or any(field.startswith(b"DSH_OPENJIUWEN_OWNER=") for field in env)):
            continue
        if image.value in drivers:
            native.append((pid, parent))
        elif len(argv) >= 2 and argv[0] in launchers:
            if argv[1] == launchers[argv[0]] or argv[1:3] == [b"-m", b"computer_use_mcp.runtime"]:
                servers.add(pid)
    return [*servers, *(pid for pid, parent in native if parent == 1 or parent in servers)]


def stop_ticket(root, token):
    if str(UUID(token)) != token:
        raise ValueError("Invalid SDK session identifier")
    live = root / TICKETS / token
    closing = live.with_suffix(".closing")
    try:
        live.rename(closing)
    except FileNotFoundError:
        pass
    try:
        leaders = [int(file.name) for file in closing.iterdir() if file.name.isdecimal()]
    except FileNotFoundError:
        return
    for leader in leaders:
        if os.name == "nt":
            stop_windows_job(leader, token)
        else:
            stop_group(leader, token)
    try:
        for file in closing.iterdir():
            file.unlink(missing_ok=True)
        closing.rmdir()
    except FileNotFoundError:
        pass


def clean(root, tokens):
    if not tokens:
        records = root / TICKETS
        tokens = {file.name.removesuffix(".closing") for file in records.iterdir()} if records.exists() else ()
        tokens = [token for token in tokens if re.fullmatch(r"[0-9a-f-]{36}", token)]
        if sys.platform == "darwin":
            def stop_legacy():
                pids = legacy_macos_processes(root)
                for pid in pids:
                    try:
                        os.kill(pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                return pids

            wait_for_exit(stop_legacy)
    for token in tokens:
        stop_ticket(root, token)


def serve(root, token, script, args):
    if os.environ[MARK] != str(UUID(token)):
        raise ValueError("Invalid SDK session identifier")
    if os.name == "nt":
        enter_windows_job(token)
    else:
        os.setsid()
    # Publishing our group is atomic with respect to clean() renaming the
    # ticket. A reset that wins before publication prevents any SDK code running.
    (root / TICKETS / token / str(os.getpid())).touch(exist_ok=False)
    sys.argv = [script, *args]
    runpy.run_path(script, run_name="__main__")


if __name__ == "__main__":
    operation, directory, *arguments = sys.argv[1:]
    try:
        if operation == "serve":
            serve(Path(directory), *arguments[:2], arguments[2:])
        elif operation == "clean":
            clean(Path(directory).resolve(), arguments)
        else:
            raise ValueError("Expected serve or clean")
    except (OSError, RuntimeError, ValueError) as error:
        sys.exit(str(error))
