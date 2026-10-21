"""프로세스 유틸 (Windows 안전).

주의: Windows에서 os.kill(pid, 0)은 '살아 있는지 확인'이 아니다.
signal 0은 CTRL_C_EVENT라서 상대 프로세스에 Ctrl+C를 보낸다. 잠금 확인 코드가 실행 중인 수집기를 스스로 중단시켰다.
"""
import ctypes
import os
import sys

PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
PROCESS_TERMINATE = 0x0001
STILL_ACTIVE = 259


def alive(pid: int) -> bool:
    if sys.platform != "win32":
        try:
            os.kill(pid, 0)
            return True
        except OSError:
            return False
    k = ctypes.windll.kernel32
    h = k.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not h:
        return False
    try:
        code = ctypes.c_ulong()
        ok = k.GetExitCodeProcess(h, ctypes.byref(code))
        return bool(ok) and code.value == STILL_ACTIVE
    finally:
        k.CloseHandle(h)


def image_name(pid: int) -> str:
    """실행 파일 경로 (다른 프로그램을 잘못 끄지 않도록 확인용)."""
    if sys.platform != "win32":
        return ""
    k = ctypes.windll.kernel32
    h = k.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not h:
        return ""
    try:
        buf = ctypes.create_unicode_buffer(1024)
        size = ctypes.c_ulong(1024)
        if k.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
            return buf.value
        return ""
    finally:
        k.CloseHandle(h)


def terminate(pid: int) -> bool:
    if sys.platform != "win32":
        try:
            os.kill(pid, 9)
            return True
        except OSError:
            return False
    k = ctypes.windll.kernel32
    h = k.OpenProcess(PROCESS_TERMINATE, False, pid)
    if not h:
        return False
    try:
        return bool(k.TerminateProcess(h, 1))
    finally:
        k.CloseHandle(h)
