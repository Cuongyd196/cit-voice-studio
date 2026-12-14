"""Windows: giữ nguyên tốc độ khi đang tạo âm thanh mà cửa sổ bị thu nhỏ.

Windows xếp chương trình không ở phía trước vào nhóm tiết kiệm điện (EcoQoS): chạy
xung thấp, trên nhân tiết kiệm điện. Đo trên i5-14400F: cùng một bài mất 9 giây khi cửa
sổ ở trước, 16-23 giây khi thu nhỏ. Chỉ xin chạy hết tốc độ trong lúc đang tạo; xong thì
trả lại cho Windows tự quản để không tốn pin.
"""
import sys
import threading
from contextlib import contextmanager

_PROCESS_POWER_THROTTLING = 4
_EXECUTION_SPEED = 1

_lock = threading.Lock()
_running = 0


def _set_full_speed(on: bool) -> bool:
    """False nếu không đổi được (hệ điều hành khác, Windows quá cũ): vẫn chạy như cũ."""
    if sys.platform != "win32":
        return False
    try:
        import ctypes
        from ctypes import wintypes

        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.GetCurrentProcess.restype = wintypes.HANDLE
        k.SetProcessInformation.argtypes = (
            wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD)
        # PROCESS_POWER_THROTTLING_STATE {Version, ControlMask, StateMask}. Control = 1,
        # State = 0: không bao giờ tiết kiệm. Control = 0: Windows tự quyết (mặc định).
        state = (wintypes.ULONG * 3)(1, _EXECUTION_SPEED if on else 0, 0)
        return bool(k.SetProcessInformation(
            k.GetCurrentProcess(), _PROCESS_POWER_THROTTLING, state, ctypes.sizeof(state)))
    except (OSError, AttributeError):
        return False


@contextmanager
def full_speed():
    """Dùng ``with full_speed():`` hoặc ``@full_speed()``. Nhiều bài chạy cùng lúc thì
    bài cuối cùng xong mới trả lại."""
    global _running
    with _lock:
        _running += 1
        if _running == 1:
            _set_full_speed(True)
    try:
        yield
    finally:
        with _lock:
            _running -= 1
            if _running == 0:
                _set_full_speed(False)
