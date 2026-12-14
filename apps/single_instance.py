"""Chỉ chạy một bản app trên Windows: mở lần hai thì đưa cửa sổ đang có lên trước.

Mỗi bản app nạp riêng một mô hình giọng nói vào RAM, nên bấm nhầm biểu tượng hai lần
là tốn gấp đôi bộ nhớ. Bản đầu giữ một mutex và đợi một event; bản sau thấy mutex đã
có thì bật event rồi thoát.

Tên gắn với thư mục cài đặt: bản chạy từ mã nguồn vẫn mở được cạnh bản đã cài.
macOS tự làm việc này với file .app; Linux chạy trong Terminal nên để nguyên.
"""
import hashlib
import sys
import threading
import time
from pathlib import Path
from typing import Callable, Optional

_ERROR_ACCESS_DENIED = 5
_ERROR_ALREADY_EXISTS = 183
_EVENT_MODIFY_STATE = 0x0002
_SYNCHRONIZE = 0x00100000
_WAIT_OBJECT_0 = 0
_SW_RESTORE = 9


def _kernel32():
    import ctypes
    from ctypes import wintypes

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateMutexW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.LPCWSTR)
    k.CreateMutexW.restype = wintypes.HANDLE
    k.CreateEventW.argtypes = (ctypes.c_void_p, wintypes.BOOL, wintypes.BOOL, wintypes.LPCWSTR)
    k.CreateEventW.restype = wintypes.HANDLE
    k.OpenEventW.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.LPCWSTR)
    k.OpenEventW.restype = wintypes.HANDLE
    k.SetEvent.argtypes = k.CloseHandle.argtypes = (wintypes.HANDLE,)
    k.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
    k.WaitForSingleObject.restype = wintypes.DWORD
    return k


def app_id() -> str:
    place = sys.executable if getattr(sys, "frozen", False) else __file__
    folder = str(Path(place).resolve().parent).lower()
    return "CITVoiceStudio-" + hashlib.sha1(folder.encode("utf-8")).hexdigest()[:12]


class SingleInstance:
    def __init__(self, name: Optional[str] = None):
        self._name = "Local\\" + (name or app_id())
        self._mutex = None
        # Hàm đưa giao diện lên trước; đặt khi cửa sổ (hoặc trình duyệt) đã mở. Trước
        # lúc đó không cần làm gì: cửa sổ sắp tự hiện.
        self.on_activate: Optional[Callable[[], None]] = None

    def acquire(self) -> bool:
        """True nếu đây là bản duy nhất. Hệ điều hành khác hoặc lỗi lạ: luôn True, thà
        mở hai bản còn hơn không mở được app."""
        if sys.platform != "win32":
            return True
        import ctypes

        k = _kernel32()
        ctypes.set_last_error(0)
        handle = k.CreateMutexW(None, False, self._name)
        error = ctypes.get_last_error()
        if not handle:
            # Bản đang chạy có quyền Administrator còn bản này thì không.
            return error != _ERROR_ACCESS_DENIED
        if error == _ERROR_ALREADY_EXISTS:
            k.CloseHandle(handle)
            return False
        self._mutex = handle
        event = k.CreateEventW(None, False, False, self._name + "-show")
        if event:
            threading.Thread(target=self._listen, args=(k, event), name="single-instance",
                             daemon=True).start()
        return True

    def release(self) -> None:
        """Gọi ngay khi cửa sổ đóng: người dùng mở lại liền thì bản mới chạy bình thường,
        không gửi tín hiệu cho một bản đang tắt."""
        if self._mutex:
            _kernel32().CloseHandle(self._mutex)
            self._mutex = None

    def _listen(self, k, event) -> None:
        while k.WaitForSingleObject(event, 0xFFFFFFFF) == _WAIT_OBJECT_0:
            action = self.on_activate
            if action is None:
                continue
            try:
                action()
            except Exception as e:
                print(f"[Desktop App] Không đưa được cửa sổ lên trước: {e}")

    def activate_running(self, timeout: float = 3.0) -> bool:
        """Nhờ bản đang chạy hiện cửa sổ lên. False nếu nó không phản hồi."""
        import ctypes

        k = _kernel32()
        event = k.OpenEventW(_EVENT_MODIFY_STATE | _SYNCHRONIZE, False, self._name + "-show")
        if not event:
            return False
        try:
            # Windows chỉ cho chương trình người dùng vừa mở (là bản này) chiếm tiền
            # cảnh; nhường quyền đó cho bản đang chạy.
            ctypes.windll.user32.AllowSetForegroundWindow(0xFFFFFFFF)
            k.SetEvent(event)
            time.sleep(timeout / 10)
            # Event tự tắt khi bản kia nhận. Vẫn lấy được ở đây nghĩa là không ai nhận.
            if k.WaitForSingleObject(event, 0) != _WAIT_OBJECT_0:
                return True
            k.SetEvent(event)
            time.sleep(timeout)
            return k.WaitForSingleObject(event, 0) != _WAIT_OBJECT_0
        finally:
            k.CloseHandle(event)


def bring_window_to_front(title: str) -> bool:
    """Đưa cửa sổ ``title`` của chính tiến trình này lên trước (mở lại nếu đang thu nhỏ)."""
    import ctypes
    import os
    from ctypes import wintypes

    user32 = ctypes.WinDLL("user32", use_last_error=True)
    proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user32.EnumWindows.argtypes = (proc, wintypes.LPARAM)
    user32.GetWindowThreadProcessId.argtypes = (wintypes.HWND, ctypes.POINTER(wintypes.DWORD))
    user32.GetWindowTextW.argtypes = (wintypes.HWND, wintypes.LPWSTR, ctypes.c_int)
    for name in ("IsWindowVisible", "IsIconic", "SetForegroundWindow"):
        getattr(user32, name).argtypes = (wintypes.HWND,)
    user32.ShowWindow.argtypes = (wintypes.HWND, ctypes.c_int)
    found = []

    @proc
    def visit(hwnd, _):
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value == os.getpid() and user32.IsWindowVisible(hwnd):
            text = ctypes.create_unicode_buffer(256)
            user32.GetWindowTextW(hwnd, text, 256)
            if text.value == title:
                found.append(hwnd)
                return False
        return True

    user32.EnumWindows(visit, 0)
    if not found:
        return False
    if user32.IsIconic(found[0]):
        user32.ShowWindow(found[0], _SW_RESTORE)  # cửa sổ đang phóng to thì vẫn phóng to
    return bool(user32.SetForegroundWindow(found[0]))
