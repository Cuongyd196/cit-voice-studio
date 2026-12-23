"""Gói cài không cần mạng: file zip hoặc thư mục người dùng đã tải sẵn.

Hai loại, đều do scripts/make_offline_packs.py tạo:
- `gpu`: Python gốc và các wheel nguyên bản của bộ hỗ trợ GPU. KHÔNG phải `gpu_venv` đã
  cài, vì venv ghi cứng đường dẫn tuyệt đối của máy tạo ra nó.
- `model`: file của một mô hình, xếp theo `models--<chủ>--<tên>/<đường dẫn trong repo>`.

Gói chứa mã chạy được (wheel, và file .py của bộ giải mã nạp bằng trust_remote_code) mà
có thể lấy từ Drive, USB hay người khác gửi. Nên không file nào được dùng trước khi khớp
dung lượng + SHA-256 trong `offline_pack_lock.json` đi kèm app.
"""
from __future__ import annotations

import hashlib
import json
import os
import platform
import shutil
import sys
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

LOCK_FILE = Path(__file__).with_name("offline_pack_lock.json")
_CHUNK = 4 << 20

_BAD_ZIP = "File zip bị hỏng hoặc chưa tải xong. Hãy tải lại gói."
_NOT_A_PACK = "Đây không phải gói cài dành cho phiên bản ứng dụng này."


class PackError(RuntimeError):
    """Gói không dùng được; nội dung là câu cho người dùng đọc."""


@dataclass(frozen=True)
class Found:
    """Một gói có đủ file: nằm trong zip hay thư mục nào, dưới tiền tố nào."""
    lock: dict
    container: Path
    prefix: str = ""


def locks() -> list[dict]:
    """Các gói app này nhận. Gói GPU phải đúng hệ điều hành và phiên bản Python của app;
    gói mô hình dùng chung mọi hệ điều hành."""
    try:
        packs = json.loads(LOCK_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    here = f"{sys.platform}-{platform.machine().lower()}"
    tag = f"{sys.version_info.major}.{sys.version_info.minor}"
    return [p for p in packs
            if p["kind"] == "model" or (p["platform"] == here and p["runtime"] == tag)]


def gpu_lock() -> Optional[dict]:
    """Khoá bộ GPU cho đúng máy này; None = hệ điều hành chưa có (cài thẳng bằng uv)."""
    return next((p for p in locks() if p["kind"] == "gpu"), None)


def requirements(lock: dict) -> str:
    """Danh sách cho `uv pip install --require-hashes`: uv tự kiểm lại lần nữa lúc cài."""
    lines = []
    for f in lock["files"]:
        if f["path"].endswith(".whl"):
            name, version = f["path"].split("-")[:2]
            lines.append(f"{name}=={version} --hash=sha256:{f['sha256']}")
    return "\n".join(lines) + "\n"


def _zip_names(path: Path) -> Optional[set[str]]:
    try:
        with zipfile.ZipFile(path) as z:
            return {n.replace("\\", "/") for n in z.namelist()}
    except (OSError, zipfile.BadZipFile):
        return None


def _match(lock: dict, container: Path, names: Optional[set[str]]) -> tuple[Found, list[str]]:
    """Khớp gói với một zip (`names`) hoặc một thư mục; trả về cả các file còn thiếu."""
    paths = [f["path"] for f in lock["files"]]
    if names is None:
        return Found(lock, container), [p for p in paths if not (container / p).is_file()]
    # Có người nén lại cả thư mục, nên mọi file nằm thêm một cấp trong zip.
    prefixes = {""} | {n.split("/", 1)[0] + "/" for n in names if "/" in n}
    return min(((Found(lock, container, pre), [p for p in paths if pre + p not in names])
                for pre in sorted(prefixes)), key=lambda r: len(r[1]))


def find(source: Path) -> list[Found]:
    """Mọi gói có ĐỦ file trong file zip hoặc thư mục đã chọn.

    Thư mục: tìm ngay trong đó, một cấp con (nhiều công cụ giải nén tự tạo thêm một cấp)
    và các file zip nằm trong đó - tải cả thư mục Drive về thì cài hết một lần. Không tìm
    sâu hơn, để lỡ chọn cả ổ đĩa cũng nhanh.
    """
    if source.is_file():
        names = _zip_names(source)
        if names is None:
            raise PackError(_BAD_ZIP)
        places: list[tuple[Path, Optional[set[str]]]] = [(source, names)]
    elif source.is_dir():
        try:
            children = sorted(source.iterdir())
        except OSError as exc:
            raise PackError("Không đọc được thư mục đã chọn.") from exc
        places = [(source, None)] + [(c, None) for c in children if c.is_dir()]
        zips = [c for c in children if c.suffix.lower() == ".zip" and c.is_file()]
        good = [(z, names) for z in zips if (names := _zip_names(z)) is not None]
        places += good
        only_broken_zips = bool(zips) and not good
    else:
        raise PackError("Không tìm thấy file hoặc thư mục đã chọn.")

    found: dict[str, Found] = {}
    nearest: Optional[tuple[float, list[str]]] = None
    for lock in locks():
        for container, names in places:
            hit, missing = _match(lock, container, names)
            if not missing:
                found.setdefault(lock["id"], hit)
                break
            ratio = len(missing) / len(lock["files"])
            if ratio < 1 and (nearest is None or ratio < nearest[0]):
                nearest = (ratio, missing)
    if found:
        return list(found.values())
    if nearest:
        raise PackError(f"Gói thiếu {len(nearest[1])} file, ví dụ {nearest[1][0]}. Hãy tải lại gói.")
    raise PackError(_BAD_ZIP if source.is_dir() and only_broken_zips else _NOT_A_PACK)


def prepare(hit: Found, staging: Path, check_cancel: Callable[[], None],
            on_bytes: Callable[[int, int, str], None], *, copy: bool = False) -> Path:
    """Kiểm mọi file, trả về thư mục chứa đủ file đã khớp mã.

    Zip: vừa giải nén ra `staging` vừa băm. Thư mục: kiểm tại chỗ, hoặc vừa chép vừa băm
    nếu `copy`. Chỉ lấy file có trong khoá, và chỉ ghi ra đĩa bằng tên trong khoá.
    """
    files = hit.lock["files"]
    total = sum(f["size"] for f in files)
    done = 0

    def check(entry: dict, src) -> None:
        nonlocal done
        dst = None
        if write:
            target = staging / entry["path"]
            target.parent.mkdir(parents=True, exist_ok=True)
            dst = open(target, "wb")
        digest, size = hashlib.sha256(), 0
        try:
            while size <= entry["size"] and (chunk := src.read(_CHUNK)):
                check_cancel()
                size += len(chunk)
                digest.update(chunk)
                if dst:
                    dst.write(chunk)
                done += len(chunk)
                on_bytes(min(done, total), total, Path(entry["path"]).name)
        finally:
            if dst:
                dst.close()
        if size != entry["size"] or digest.hexdigest() != entry["sha256"]:
            raise PackError(f"File {entry['path']} trong gói bị hỏng hoặc đã bị sửa. Hãy tải lại gói.")

    if hit.container.is_dir():
        write = copy
        for entry in files:
            check_cancel()
            with open(hit.container / entry["path"], "rb") as src:
                check(entry, src)
        return staging if copy else hit.container

    write = True
    try:
        with zipfile.ZipFile(hit.container) as z:
            members = {i.filename.replace("\\", "/"): i for i in z.infolist()}
            for entry in files:
                check_cancel()
                with z.open(members[hit.prefix + entry["path"]]) as src:
                    check(entry, src)
    except (zipfile.BadZipFile, EOFError, NotImplementedError) as exc:
        raise PackError(_BAD_ZIP) from exc
    return staging


def _same_file(path: Path, entry: dict) -> bool:
    try:
        if path.stat().st_size != entry["size"]:
            return False
        with open(path, "rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest() == entry["sha256"]
    except OSError:
        return False


def _keep_other_models(repo: Path, sha: str) -> None:
    """`refs/main` sắp trỏ sang `sha`: mang theo các file chỉ có ở bản cũ.

    Nhiều mô hình chung một repo (VieNeu int8, fp32, GPU) và app tìm file theo
    `refs/main`. Đổi bản mà không mang theo thì các mô hình đã tải trước đó bị báo
    "chưa tải", trong khi người dùng cách này thường không tải lại nổi.
    """
    try:
        old = (repo / "refs" / "main").read_text(encoding="utf-8").strip()
    except OSError:
        return
    old_dir, new_dir = repo / "snapshots" / old, repo / "snapshots" / sha
    if not old or old == sha or not old_dir.is_dir():
        return
    for src in old_dir.rglob("*"):
        dst = new_dir / src.relative_to(old_dir)
        if not src.is_file() or dst.exists():
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        try:
            os.link(os.path.realpath(src), dst)  # cùng ổ đĩa: không tốn thêm chỗ
        except OSError:
            shutil.copy2(src, dst)


def install_model(hit: Found, hub: Path, check_cancel: Callable[[], None],
                  on_bytes: Callable[[int, int, str], None]) -> None:
    """Đưa mô hình vào cache của huggingface_hub, đúng như khi tải qua mạng.

    Kiểm xong TẤT CẢ rồi mới đụng tới cache, và ghi `refs/main` sau cùng: gói hỏng hay
    huỷ giữa chừng thì các mô hình đang có vẫn nguyên.
    """
    staging = hub.parent / "offline-pack"
    shutil.rmtree(staging, ignore_errors=True)  # còn sót nếu app bị tắt giữa chừng lần trước
    try:
        files = prepare(hit, staging, check_cancel, on_bytes, copy=True)
        for entry in hit.lock["files"]:
            folder, rel = entry["path"].split("/", 1)
            dst = hub / folder / "snapshots" / hit.lock["repos"][folder]["sha"] / rel
            # Bộ giải mã dùng chung có thể đang được mô hình hiện tại mở: Windows không
            # cho ghi đè. Đúng file rồi thì để yên.
            if _same_file(dst, entry):
                continue
            dst.parent.mkdir(parents=True, exist_ok=True)
            os.replace(files / entry["path"], dst)
        for folder, repo in hit.lock["repos"].items():
            if repo["pinned"]:
                continue  # app hỏi thẳng sha, không qua refs/main
            _keep_other_models(hub / folder, repo["sha"])
            ref = hub / folder / "refs" / "main"
            ref.parent.mkdir(parents=True, exist_ok=True)
            ref.write_text(repo["sha"], encoding="utf-8")
    finally:
        shutil.rmtree(staging, ignore_errors=True)
