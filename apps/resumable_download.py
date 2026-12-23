"""Tải file lớn qua mạng chậm hay chập chờn: đứt đâu nối đó, không giới hạn tổng thời gian.

Dùng cho bộ hỗ trợ GPU (riêng PyTorch 3,46 GB). `uv pip install` không tải tiếp được file
dở, nên mạng rớt một lần là mất hết phần đã tải.

Chỉ bỏ cuộc khi thử nhiều lần liên tiếp mà KHÔNG nhận thêm được byte nào. File dở nằm lại
dạng `.part`, kể cả khi huỷ hay tắt app, lần sau tải tiếp.
"""
from __future__ import annotations

import hashlib
import time
import urllib.error
import urllib.request
from http.client import HTTPException
from pathlib import Path
from typing import Callable

from apps.runtime_paths import https_context

_UA = "CIT-Voice-Studio (python-urllib)"
_READ_TIMEOUT = 20           # giây không nhận được gì thì nối lại; cũng là độ trễ tối đa khi huỷ
# Số lần nối liên tiếp không nhận thêm byte nào thì dừng. Chưa từng nhận được gì là máy chủ
# bị chặn: báo sớm (~2 phút). Đang tải mà rớt mạng: chờ ~30 phút, để tải qua đêm được.
_MAX_IDLE_TRIES = 8
_MAX_IDLE_TRIES_STARTED = 60
_CHUNK = 256 * 1024


class DownloadError(RuntimeError):
    """Nội dung là câu cho người dùng đọc."""


def _wait(seconds: float, check_cancel: Callable[[], None]) -> None:
    end = time.monotonic() + seconds
    while (left := end - time.monotonic()) > 0:
        check_cancel()
        time.sleep(min(0.25, left))


def _matches(path: Path, entry: dict) -> bool:
    if path.stat().st_size != entry["size"]:
        return False
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest() == entry["sha256"]


def _receive(entry: dict, part: Path, check_cancel, on_size: Callable[[int], None]) -> None:
    """Một lượt kết nối, nối tiếp vào `part`. Đứt giữa chừng thì ném OSError/HTTPException."""
    have = part.stat().st_size if part.exists() else 0
    headers = {"User-Agent": _UA, "Accept-Encoding": "identity"}
    if have:
        headers["Range"] = f"bytes={have}-"
    req = urllib.request.Request(entry["url"], headers=headers)
    with urllib.request.urlopen(req, timeout=_READ_TIMEOUT, context=https_context()) as resp:
        # Máy chủ (hoặc proxy ở giữa) bỏ qua Range thì nó gửi lại từ đầu: ghi đè.
        resumed = have and resp.status == 206 and \
            resp.headers.get("Content-Range", "").startswith(f"bytes {have}-")
        if not resumed:
            have = 0
        with open(part, "ab" if resumed else "wb") as f:
            # read1: có byte nào trả byte đó, để mạng rất chậm vẫn báo tiến trình và huỷ được.
            while have < entry["size"] and (chunk := resp.read1(_CHUNK)):
                check_cancel()
                f.write(chunk)
                have += len(chunk)
                on_size(have)
    if have < entry["size"]:
        raise ConnectionError("kết nối đóng sớm")


def _fetch(entry: dict, dest: Path, check_cancel, on_size, on_retry, started: bool) -> bool:
    """Trả về True nếu đã từng nhận được dữ liệu từ mạng trong lượt chạy này."""
    part = dest.with_name(dest.name + ".part")
    idle = 0
    damaged = False
    while True:
        check_cancel()
        before = part.stat().st_size if part.exists() else 0
        if before < entry["size"]:
            try:
                _receive(entry, part, check_cancel, on_size)
            except (OSError, HTTPException) as exc:  # URLError, HTTPError, timeout đều là OSError
                if isinstance(exc, urllib.error.HTTPError) and exc.code in (404, 410):
                    raise DownloadError(
                        "File cần tải không còn trên máy chủ. Hãy cập nhật ứng dụng rồi thử lại.") from exc
                after = part.stat().st_size if part.exists() else 0
                idle = 0 if after > before else idle + 1
                started = started or after > before
                print(f"[Tải file] {entry['path']}: dừng ở {after}/{entry['size']} byte ({exc!r})")
                if idle >= (_MAX_IDLE_TRIES_STARTED if started else _MAX_IDLE_TRIES):
                    raise DownloadError(
                        "Mất kết nối khi đang tải. Phần đã tải được giữ lại, bấm Thử lại để tải tiếp.") from exc
                on_retry()
                _wait(min(2 ** idle, 30), check_cancel)
                continue
        if _matches(part, entry):
            part.replace(dest)
            return True
        # Đủ byte mà sai mã: file dở bị hỏng, chỉ còn cách tải lại từ đầu, một lần.
        part.unlink()
        on_size(0)
        if damaged:
            raise DownloadError("File tải về bị hỏng. Kiểm tra mạng hoặc phần mềm diệt virus rồi thử lại.")
        damaged = True


def downloaded_bytes(files: list[dict], folder: Path) -> int:
    total = 0
    for entry in files:
        for name in (entry["path"], entry["path"] + ".part"):
            if (folder / name).is_file():
                total += (folder / name).stat().st_size
                break
    return total


def fetch_all(files: list[dict], folder: Path, check_cancel: Callable[[], None],
              on_bytes: Callable[[int, int, str], None]) -> None:
    """Tải mọi file (`path`, `url`, `size`, `sha256`) vào `folder`, đã kiểm mã từng file."""
    folder.mkdir(parents=True, exist_ok=True)
    total = sum(f["size"] for f in files)
    base = 0
    started = False
    for entry in files:
        dest = folder / entry["path"]
        if not dest.is_file() or not _matches(dest, entry):
            dest.unlink(missing_ok=True)
            have = 0

            def on_size(n: int) -> None:
                nonlocal have
                have = n
                on_bytes(base + n, total, entry["path"])

            def on_retry() -> None:
                on_bytes(base + have, total, "Mất kết nối, đang tự nối lại...")

            started = _fetch(entry, dest, check_cancel, on_size, on_retry, started)
        base += entry["size"]
        on_bytes(base, total, entry["path"])
