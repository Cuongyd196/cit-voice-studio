"""Dự án của menu "Tạo Video" lưu trên ổ đĩa, và chỗ ghi tạm file MP4 lúc xuất.

Bố cục: ``%LOCALAPPDATA%/CitVoiceStudio/tao-video/``
    <id>/project.json   nội dung dự án do giao diện gửi, ghi nguyên tử
    <id>/files/<hex>.*  ảnh trang chiếu, giọng đọc từng cảnh và nhạc nền
    <id>/video/*.mp4    video đã xuất, khi không chọn thư mục khác
    .exports/<hex>.mp4  video đang xuất; lưu xong thì chuyển đi

Giao diện dựng và mã hoá video (WebCodecs) rồi gửi MP4 xuống từng phần: video dài
không phải nằm trọn trong RAM, cũng không đi qua chuỗi base64 như ``save_file``.
"""
import json
import os
import re
import shutil
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from apps import history_store, save_settings
from apps.remote_access import require_this_machine

router = APIRouter(dependencies=[Depends(require_this_machine)])

MAX_IMAGE_BYTES = 25 * 1024 * 1024
MAX_MUSIC_BYTES = 50 * 1024 * 1024
MAX_PROJECT_BYTES = 5 * 1024 * 1024
MAX_SCENES = 300
MAX_CHUNK_BYTES = 32 * 1024 * 1024
DISK_RESERVE_BYTES = 200 * 1024 * 1024
# File không cảnh nào dùng nữa thì xoá khi mở dự án, trừ file vừa tạo: có thể giao
# diện chưa kịp lưu dự án trỏ tới nó.
_ORPHAN_AGE = 3600

_ID_RE = re.compile(r"^[0-9a-f]{32}$")
_FILE_RE = re.compile(r"^[0-9a-f]{32}\.(png|jpg|webp|wav|mp3|m4a|ogg|flac)$")
_MEDIA = {".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".wav": "audio/wav",
          ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".flac": "audio/flac"}
_lock = threading.Lock()


def video_dir() -> Path:
    return Path(os.getenv("LOCALAPPDATA") or Path.home()) / "CitVoiceStudio" / "tao-video"


def _project_dir(project_id: str) -> Path:
    if not _ID_RE.match(project_id or ""):
        raise HTTPException(status_code=404, detail="Không tìm thấy dự án video.")
    return video_dir() / project_id


def _read(project_id: str) -> dict:
    try:
        data = json.loads((_project_dir(project_id) / "project.json").read_text(encoding="utf-8"))
        if not isinstance(data, dict) or not isinstance(data.get("scenes"), list):
            raise ValueError("scenes")
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail="Không tìm thấy dự án video.") from e
    except (OSError, ValueError) as e:
        raise HTTPException(status_code=409, detail="Không đọc được dự án video này.") from e
    data["id"] = project_id
    return data


def _write(project_id: str, data: dict) -> dict:
    folder = _project_dir(project_id)
    data = {**data, "id": project_id, "updated_at": int(time.time() * 1000)}
    text = json.dumps(data, ensure_ascii=False)
    if len(text.encode("utf-8")) > MAX_PROJECT_BYTES:
        raise HTTPException(status_code=413, detail="Dự án video quá lớn để lưu.")
    tmp = None
    try:
        folder.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=folder, delete=False, suffix=".tmp") as f:
            tmp = Path(f.name)
            f.write(text)
        os.replace(tmp, folder / "project.json")
    except OSError as e:
        raise HTTPException(status_code=500, detail="Không lưu được dự án video. Hãy kiểm tra dung lượng ổ đĩa.") from e
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)
    return data


def _used_files(value: Any) -> set:
    """Mọi tên file nhắc tới trong dự án, ở bất kỳ trường nào."""
    if isinstance(value, str):
        return {value} if _FILE_RE.match(value) else set()
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, list):
        return set().union(*(_used_files(item) for item in value))
    return set()


def _remove_unused(project_id: str, data: dict) -> None:
    used, cutoff = _used_files(data), time.time() - _ORPHAN_AGE
    for path in (_project_dir(project_id) / "files").glob("*"):
        try:
            if path.name not in used and path.stat().st_mtime < cutoff:
                path.unlink()
        except OSError:
            pass  # đang bị giữ: để lần sau


def _disk_usage(project_id: str) -> dict:
    """Số byte dự án chiếm trên ổ đĩa (ảnh, giọng, video) và số video đã xuất."""
    total, videos, folder = 0, 0, _project_dir(project_id)
    for place in (folder, folder / "files", folder / "video"):
        try:
            with os.scandir(place) as entries:
                for entry in entries:
                    if entry.is_file():
                        total += entry.stat().st_size
                        videos += place.name == "video" and entry.name.lower().endswith(".mp4")
        except OSError:
            pass  # chưa có thư mục con, hoặc vừa bị xoá
    return {"bytes": total, "videos": videos}


class ProjectBody(BaseModel):
    name: str = Field(max_length=200)
    portrait: bool = False
    captions: bool = False
    music: dict[str, Any] | None = None
    scenes: list[dict[str, Any]] = Field(min_length=1, max_length=MAX_SCENES)


@router.get("/api/video/projects")
def list_projects():
    """Các dự án, mới sửa trước. Dự án hỏng thì bỏ qua, không chặn cả danh sách."""
    found = []
    for path in video_dir().glob("*/project.json"):
        try:
            data = _read(path.parent.name)
        except HTTPException:
            continue
        found.append({
            "id": data["id"], "name": str(data.get("name", "")), "portrait": bool(data.get("portrait")),
            "scene_count": len(data["scenes"]), "updated_at": data.get("updated_at") or 0,
            **_disk_usage(data["id"]),
        })
    return {"projects": sorted(found, key=lambda p: p["updated_at"], reverse=True)}


@router.post("/api/video/projects")
def create_project(body: ProjectBody):
    return _write(uuid.uuid4().hex, body.model_dump())


@router.get("/api/video/projects/{project_id}")
def open_project(project_id: str):
    with _lock:
        data = _read(project_id)
        _remove_unused(project_id, data)
    return data


@router.put("/api/video/projects/{project_id}")
def save_project(project_id: str, body: ProjectBody):
    with _lock:
        _read(project_id)  # đã xoá thì không lưu ngược trở lại
        return _write(project_id, body.model_dump())


@router.delete("/api/video/projects/{project_id}")
def delete_project(project_id: str):
    folder = _project_dir(project_id)
    with _lock:
        if not folder.is_dir():
            raise HTTPException(status_code=404, detail="Không tìm thấy dự án video.")
        # Xoá project.json trước: file nào đang bị giữ thì dự án vẫn biến khỏi danh sách.
        try:
            (folder / "project.json").unlink(missing_ok=True)
        except OSError as e:
            raise HTTPException(status_code=500, detail="Không xoá được dự án video. Vui lòng thử lại.") from e
        shutil.rmtree(folder, ignore_errors=True)
    return {"status": "ok"}


@router.post("/api/video/projects/{project_id}/open-folder")
def open_project_folder(project_id: str):
    """Mở thư mục của dự án trong trình quản lý file (trên máy chạy server)."""
    folder = _project_dir(project_id)
    if not folder.is_dir():
        raise HTTPException(status_code=404, detail="Không tìm thấy dự án video.")
    try:
        save_settings.open_path(folder)
    except OSError as e:
        raise HTTPException(status_code=500, detail="Không mở được thư mục dự án.") from e
    return {"status": "ok"}


def _image_suffix(data: bytes) -> str:
    """Nhận dạng theo nội dung, không tin tên file."""
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    raise HTTPException(status_code=415, detail="Chỉ nhận ảnh PNG, JPG hoặc WebP.")


def _music_suffix(data: bytes) -> str:
    """Nhận dạng theo nội dung, không tin tên file."""
    if data.startswith(b"ID3") or (len(data) > 1 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0 and data[1] & 0x06):
        return ".mp3"
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return ".wav"
    if data[4:8] == b"ftyp":
        return ".m4a"
    if data.startswith(b"OggS"):
        return ".ogg"
    if data.startswith(b"fLaC"):
        return ".flac"
    raise HTTPException(status_code=415, detail="Chỉ nhận nhạc MP3, WAV, M4A, OGG hoặc FLAC.")


def new_file(project_id: str, suffix: str) -> Path:
    """Đường dẫn cho một file mới của dự án (dự án phải còn tồn tại)."""
    _read(project_id)
    folder = _project_dir(project_id) / "files"
    folder.mkdir(parents=True, exist_ok=True)
    return folder / f"{uuid.uuid4().hex}{suffix}"


@router.post("/api/video/projects/{project_id}/images")
async def add_image(project_id: str, image: UploadFile = File(...)):
    data = await image.read(MAX_IMAGE_BYTES + 1)
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Ảnh quá lớn, tối đa 25 MB mỗi ảnh.")
    path = new_file(project_id, _image_suffix(data))
    try:
        path.write_bytes(data)
    except OSError as e:
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="Không lưu được ảnh. Hãy kiểm tra dung lượng ổ đĩa.") from e
    return {"file": path.name}


@router.post("/api/video/projects/{project_id}/music")
async def add_music(project_id: str, music: UploadFile = File(...)):
    data = await music.read(MAX_MUSIC_BYTES + 1)
    if len(data) > MAX_MUSIC_BYTES:
        raise HTTPException(status_code=413, detail="File nhạc quá lớn, tối đa 50 MB.")
    path = new_file(project_id, _music_suffix(data))
    try:
        path.write_bytes(data)
    except OSError as e:
        path.unlink(missing_ok=True)
        raise HTTPException(status_code=500, detail="Không lưu được nhạc nền. Hãy kiểm tra dung lượng ổ đĩa.") from e
    return {"file": path.name}


@router.get("/api/video/projects/{project_id}/files/{name}")
def project_file(project_id: str, name: str):
    path = _project_dir(project_id) / "files" / name
    if not _FILE_RE.match(name) or not path.is_file():
        raise HTTPException(status_code=404, detail="File của dự án không còn trên ổ đĩa.")
    # Tên file không bao giờ dùng lại cho nội dung khác.
    return FileResponse(path, media_type=_MEDIA[path.suffix],
                        headers={"Cache-Control": "private, max-age=31536000, immutable"})


# ---- Xuất MP4 ----

class ExportBody(BaseModel):
    expected_bytes: int = Field(ge=0)


def _exports_dir() -> Path:
    return video_dir() / ".exports"


def export_path(export_id: str) -> Path:
    path = _exports_dir() / f"{export_id}.mp4"
    if not _ID_RE.match(export_id or "") or not path.is_file():
        raise HTTPException(status_code=404, detail="Video đã xuất không còn. Hãy xuất lại.")
    return path


def export_folder(project_id: str) -> Path:
    """Chỗ lưu video mặc định: thư mục "video" trong dự án (dự án phải còn tồn tại)."""
    _read(project_id)
    folder = _project_dir(project_id) / "video"
    folder.mkdir(exist_ok=True)
    return folder


@router.post("/api/video/exports")
def start_export(body: ExportBody):
    folder = _exports_dir()
    folder.mkdir(parents=True, exist_ok=True)
    history_store.remove_stale_files(folder, "*.mp4")  # app bị tắt giữa lúc xuất
    free, need = history_store.disk_free(folder), body.expected_bytes + DISK_RESERVE_BYTES
    if free is not None and free < need:
        raise HTTPException(
            status_code=507,
            detail=f"Ổ đĩa {folder.anchor} chỉ còn trống {free // 1024 ** 2} MB, không đủ để xuất video "
                   f"(cần khoảng {need // 1024 ** 2} MB). Hãy xoá bớt file rồi thử lại.")
    export_id = uuid.uuid4().hex
    (folder / f"{export_id}.mp4").touch()
    return {"id": export_id}


@router.put("/api/video/exports/{export_id}")
async def write_export(export_id: str, position: int, request: Request):
    """Ghi một phần của MP4 vào đúng vị trí (bộ đóng gói quay lại sửa phần đầu file)."""
    path = export_path(export_id)
    if position < 0:
        raise HTTPException(status_code=400, detail="Vị trí ghi video không hợp lệ.")
    data = bytearray()
    async for part in request.stream():
        data += part
        if len(data) > MAX_CHUNK_BYTES:
            raise HTTPException(status_code=413, detail="Phần video gửi lên quá lớn.")
    try:
        with path.open("r+b") as f:
            f.seek(position)
            f.write(data)
    except OSError as e:
        raise HTTPException(status_code=507, detail="Không ghi được video. Hãy kiểm tra dung lượng ổ đĩa.") from e
    return {"status": "ok"}


@router.get("/api/video/exports/{export_id}")
def download_export(export_id: str, filename: str = "video.mp4"):
    return FileResponse(export_path(export_id), media_type="video/mp4", filename=filename)


@router.delete("/api/video/exports/{export_id}")
def discard_export(export_id: str):
    try:
        export_path(export_id).unlink()
    except (HTTPException, OSError):
        pass  # đã lưu đi nơi khác, hoặc đang bị giữ: dọn sau 1 ngày
    return {"status": "ok"}
