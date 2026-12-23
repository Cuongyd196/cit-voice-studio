"""Bật/tắt việc huggingface_hub và transformers ra mạng, ngay trong lúc app chạy.

Vì sao cần: `from_pretrained` luôn hỏi HuggingFace xem có file phụ hay bản mới không, dù
mô hình đã đủ trên máy. Mất mạng hẳn thì thư viện tự lùi về cache, nhưng lỗi SSL/proxy
(hay gặp khi nhà mạng chặn hoặc chập chờn) thì ném lỗi luôn - người cài mô hình từ file
vẫn không nạp được. Nên: mô hình đã tải đủ thì nạp thuần từ máy, chỉ lúc tải mới ra mạng.

Biến môi trường HF_HUB_OFFLINE chỉ được đọc lúc import, nên phải đổi thẳng trong thư viện.
"""
from __future__ import annotations

import os
import sys
import threading
from contextlib import contextmanager

_lock = threading.RLock()
_offline = False
_online_jobs = 0


def _apply() -> None:
    from huggingface_hub import constants
    from huggingface_hub.utils import reset_sessions

    value = bool(os.environ.get("HF_HUB_OFFLINE")) or (_offline and _online_jobs == 0)
    constants.HF_HUB_OFFLINE = value
    reset_sessions()  # session đã tạo giữ nguyên chế độ lúc nó được tạo
    hub = sys.modules.get("transformers.utils.hub")
    if hub is not None and hasattr(hub, "_is_offline_mode"):
        hub._is_offline_mode = value  # transformers chép cờ này lúc import


def set_offline(value: bool) -> None:
    global _offline
    with _lock:
        _offline = value
        _apply()


@contextmanager
def online():
    """Bao quanh chỗ thật sự tải mô hình."""
    global _online_jobs
    with _lock:
        _online_jobs += 1
        _apply()
    try:
        yield
    finally:
        with _lock:
            _online_jobs -= 1
            _apply()
