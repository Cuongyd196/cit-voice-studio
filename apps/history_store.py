"""Lịch sử tạo giọng lưu trên ổ đĩa, giữ nguyên sau khi tắt/mở ứng dụng.

Vì sao không lưu ở trình duyệt: bản desktop chạy PyWebView, mà ``webview.start()``
mặc định ``private_mode=True`` - localStorage/IndexedDB bị xoá mỗi lần tắt app.

Bố cục: ``%LOCALAPPDATA%/CitVoiceStudio/history/``
    index.json        danh sách mục (mới nhất trước), ghi nguyên tử
    <tên>.wav|.mp3    audio, tên dạng "2026-09-24_20-14-12_Minh Đức_3f2a1b2c"
    <tên>.srt         phụ đề (nếu có)
    <tên>.segments.json  vị trí từng câu trong audio, để sửa từng câu (mục "editable")
(mục lưu trước khi có tên dễ đọc thì <tên> là id)

KHÔNG tự xoá: bài đã tạo là thành quả của người dùng. Trước đây app lặng lẽ xoá bài
cũ nhất khi vượt 300 bài / 1 GB - mà WAV 48 kHz ~330 MB/giờ, nên 3 bài dài 1 giờ đã
đầy, và một bài > 1 GB (~3 giờ) bị xoá ngay sau khi tạo xong. Giờ tab Lịch sử hiện
số bài + dung lượng + thư mục (``GET /api/history/info``) và nhắc người dùng tự dọn
khi vượt ``WARN_BYTES`` hoặc ổ đĩa còn dưới ``LOW_DISK_BYTES``.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse

WARN_BYTES = 5 * 1024 ** 3      # lịch sử lớn hơn: nhắc dọn
LOW_DISK_BYTES = 2 * 1024 ** 3  # ổ đĩa còn trống ít hơn: nhắc dọn
MAX_UPLOAD_BYTES = 300 * 1024 * 1024
MAX_TEXT_CHARS = 200_000

_ID_RE = re.compile(r"^[0-9a-f]{32}$")  # chặn path traversal: id chỉ là uuid hex
_AUDIO_EXT = {"wav": ".wav", "mp3": ".mp3"}
_MODES = {"tts", "clone", "conversation", "pdf", "batch"}
# Ky tu cam trong ten file Windows (va ky tu dieu khien).
_BAD_NAME_CHARS = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')
_lock = threading.Lock()


def history_dir() -> Path:
    return Path(os.getenv("LOCALAPPDATA") or Path.home()) / "CitVoiceStudio" / "history"


def disk_free(folder: Path) -> Optional[int]:
    """Số byte còn trống ở ổ chứa ``folder`` (thư mục chưa tạo cũng được); None nếu không đọc được."""
    for d in (folder, *folder.parents):
        if d.exists():
            try:
                return shutil.disk_usage(d).free
            except OSError:
                return None
    return None


def _index_path() -> Path:
    return history_dir() / "index.json"


def _load() -> list:
    try:
        data = json.loads(_index_path().read_text(encoding="utf-8"))
        return [e for e in data.get("entries", []) if isinstance(e, dict) and _ID_RE.match(str(e.get("id", "")))]
    except FileNotFoundError:
        return []
    except (OSError, ValueError, AttributeError) as e:
        # Index hỏng: KHÔNG ghi đè (còn cứu tay được); bắt đầu danh sách rỗng.
        print(f"⚠️ Lịch sử lỗi ({_index_path()}): {e}")
        return []


def _save(entries: list) -> None:
    d = history_dir()
    d.mkdir(parents=True, exist_ok=True)
    tmp = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", dir=d, delete=False, suffix=".tmp") as f:
            tmp = Path(f.name)
            json.dump({"version": 1, "entries": entries}, f, ensure_ascii=False, indent=1)
        os.replace(tmp, _index_path())
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)


def _stem(entry: dict) -> str:
    """Ten goc cua file tren dia. Muc cu (truoc khi co truong "file") dung id.

    "file" doc tu index.json: gia tri co dang duong dan (sua tay / hong) thi bo qua.
    """
    name = entry.get("file")
    if not name or _BAD_NAME_CHARS.search(name) or name.startswith("."):
        return entry["id"]
    return name


def _friendly_stem(entry: dict) -> str:
    """Ten de doc khi mo thu muc: "2026-09-24_20-14-12_Minh Đức_3f2a1b2c".

    Kem 8 ky tu dau cua id de khong trung khi tao hai ban cung giay.
    """
    stamp = time.strftime("%Y-%m-%d_%H-%M-%S", time.localtime(entry["timestamp"] / 1000))
    voice = _BAD_NAME_CHARS.sub("", entry.get("voice_name") or "").strip()[:40] or "voice"
    return f"{stamp}_{voice}_{entry['id'][:8]}"


def _files_of(entry: dict) -> list:
    d = history_dir()
    out = [d / f"{_stem(entry)}{_AUDIO_EXT.get(entry.get('format'), '.wav')}"]
    if entry.get("has_subtitles"):
        out.append(d / f"{_stem(entry)}.srt")
    if entry.get("editable"):
        out.append(_segments_path(entry))
    return out


def _segments_path(entry: dict) -> Path:
    return history_dir() / f"{_stem(entry)}.segments.json"


def _write_json(path: Path, data) -> int:
    """Ghi nguyên tử; trả số byte."""
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    tmp = path.with_name(f"{_TEMP_PREFIX}{uuid.uuid4().hex}.json")
    try:
        tmp.write_bytes(raw)
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)
    return len(raw)


# ---------------------------------------------------------------------------
# Windows không cho thay/xoá file đang mở. Trình duyệt phát bài dài chỉ tải trước
# một đoạn rồi giữ kết nối (kể cả khi đã tạm dừng), nên FileResponse giữ file mở
# suốt: "nghe câu gốc rồi bấm Giữ" sẽ báo lỗi. Vì vậy ghi lại các lượt đang gửi
# file audio và ngắt chúng trước khi thay/xoá; trình phát cần thì tự tải lại.
# ---------------------------------------------------------------------------
_sending: dict = {}   # đường dẫn -> {(event loop, task)}
_sending_lock = threading.Lock()


class _AudioResponse(FileResponse):
    """``FileResponse`` ngắt được từ luồng khác (``_when_released``)."""

    async def __call__(self, scope, receive, send) -> None:
        import asyncio

        key = str(self.path)
        task = asyncio.ensure_future(super().__call__(scope, receive, send))
        item = (asyncio.get_running_loop(), task)
        with _sending_lock:
            _sending.setdefault(key, set()).add(item)
        try:
            await asyncio.wait({task})
            if not task.cancelled():   # bị ngắt: kết thúc lặng lẽ, uvicorn đóng kết nối
                task.result()
        finally:
            task.cancel()   # chính request bị huỷ: đừng để lượt gửi chạy tiếp
            with _sending_lock:
                items = _sending.get(key, set())
                items.discard(item)
                if not items:
                    _sending.pop(key, None)


def _when_released(path: Path, action, timeout: float):
    """Chạy ``action()`` (thay/xoá ``path``); file đang được phát thì ngắt lượt phát
    rồi thử lại, quá ``timeout`` giây (chương trình khác giữ file) thì ném PermissionError."""
    deadline = time.monotonic() + timeout
    while True:
        with _sending_lock:
            items = list(_sending.get(str(path), ()))
        for loop, task in items:
            try:
                loop.call_soon_threadsafe(task.cancel)
            except RuntimeError:
                pass   # event loop đã đóng
        try:
            return action()
        except PermissionError:
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.05)


def _remove_files(entry: dict) -> None:
    if entry.get("editable"):
        # Bản cũ của các câu đã thay (để hoàn tác) nằm ở file tạm: xoá mục thì xoá luôn.
        try:
            segs = json.loads(_segments_path(entry).read_text(encoding="utf-8"))["segments"]
            old_ids = [old["id"] for seg in segs for old in seg.get("undo") or []]
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            old_ids = []
        for old_id in old_ids:
            if _PREVIEW_RE.match(str(old_id)):
                try:
                    (history_dir() / f"{_TEMP_PREFIX}{old_id}.wav").unlink(missing_ok=True)
                except OSError:
                    pass  # đang phát dở: file tạm tự dọn sau 1 ngày
    for p in _files_of(entry):
        try:
            _when_released(p, lambda p=p: p.unlink(missing_ok=True), timeout=1.0)
        except OSError:
            pass  # file đang bị khoá: để lại rác nhỏ còn hơn làm hỏng thao tác xoá


def _public(entry: dict) -> dict:
    e = dict(entry)
    e["audio_url"] = f"/api/history/{entry['id']}/audio"
    if entry.get("has_subtitles"):
        e["subtitles_url"] = f"/api/history/{entry['id']}/subtitles.srt"
    return e


def _get(entry_id: str) -> dict:
    if not _ID_RE.match(entry_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy bản đã tạo này.")
    for e in _load():
        if e["id"] == entry_id:
            return e
    raise HTTPException(status_code=404, detail="Không tìm thấy bản đã tạo này.")


router = APIRouter(tags=["History"])


@router.get("/api/history")
def list_history():
    """Toàn bộ lịch sử, mới nhất trước (không kèm audio - lấy qua ``audio_url``)."""
    with _lock:
        return {"entries": [_public(e) for e in _load()]}


@router.get("/api/history/info")
def history_info():
    """Số bài, dung lượng, thư mục và dung lượng ổ còn trống - cho dòng ghi chú ở
    tab Lịch sử. ``warn``: nên nhắc người dùng dọn bớt."""
    with _lock:
        entries = _load()
    d = history_dir()
    total = sum(int(e.get("size", 0)) for e in entries)
    free = disk_free(d)
    return {
        "count": len(entries),
        "bytes": total,
        "folder": str(d),
        "disk_free": free,
        "warn": total > WARN_BYTES or (free is not None and free < LOW_DISK_BYTES),
    }


@router.post("/api/history/open-folder")
def open_history_folder():
    """Mở thư mục lịch sử trong trình quản lý file (trên máy chạy server)."""
    d = history_dir()
    d.mkdir(parents=True, exist_ok=True)
    try:
        if sys.platform == "win32":
            os.startfile(d)  # noqa: S606 - thư mục của chính app
        elif sys.platform == "darwin":
            subprocess.Popen(["open", str(d)])
        else:
            subprocess.Popen(["xdg-open", str(d)])
    except OSError as e:
        raise HTTPException(status_code=500, detail="Không mở được thư mục bản đã tạo.") from e
    return {"status": "ok", "path": str(d)}


@router.post("/api/history")
async def add_history(
    audio: UploadFile = File(...),
    text: str = Form(...),
    voice_id: str = Form(""),
    voice_name: str = Form(""),
    duration_seconds: float = Form(0.0),
    format: str = Form("wav"),
    mode: str = Form("tts"),
    subtitles: Optional[str] = Form(None),
):
    """Lưu một bản audio vừa tạo (kèm phụ đề SRT nếu có) vào lịch sử."""
    fmt = format.lower()
    if fmt not in _AUDIO_EXT:
        raise HTTPException(status_code=400, detail="Định dạng audio phải là wav hoặc mp3.")
    data = await audio.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise HTTPException(status_code=400, detail="File audio rỗng.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File audio quá lớn để lưu vào Bản đã tạo.")

    entry = _new_entry(text, voice_id, voice_name, duration_seconds, fmt, mode, subtitles, len(data))
    return _store(entry, lambda target: target.write_bytes(data), subtitles)


def _new_entry(text, voice_id, voice_name, duration_seconds, fmt, mode, subtitles, size) -> dict:
    entry = {
        "id": uuid.uuid4().hex,
        "text": text[:MAX_TEXT_CHARS],
        "voice_id": voice_id[:200],
        "voice_name": voice_name[:200],
        "duration_seconds": max(0.0, float(duration_seconds)),
        "format": fmt,
        "mode": mode if mode in _MODES else "tts",
        "timestamp": int(time.time() * 1000),
        "size": int(size),
        "has_subtitles": bool(subtitles and subtitles.strip()),
    }
    entry["file"] = _friendly_stem(entry)
    return entry


def _store(entry: dict, write_audio, subtitles: Optional[str], segments: Optional[dict] = None) -> dict:
    """Ghi audio (qua ``write_audio(đường_dẫn)``) + phụ đề + vị trí câu, thêm vào index."""
    with _lock:
        d = history_dir()
        d.mkdir(parents=True, exist_ok=True)
        try:
            write_audio(d / f"{entry['file']}{_AUDIO_EXT[entry['format']]}")
            if entry["has_subtitles"]:
                # write_bytes: write_text trên Windows tự đổi \n -> \r\n.
                srt = subtitles.encode("utf-8")
                (d / f"{entry['file']}.srt").write_bytes(srt)
                entry["size"] += len(srt)
            if segments is not None:
                entry["editable"] = True
                entry["size"] += _write_json(_segments_path(entry), segments)
            _save([entry] + _load())
        except OSError as e:
            _remove_files(entry)
            raise HTTPException(status_code=500, detail="Không lưu được bản đã tạo. Hãy kiểm tra dung lượng ổ đĩa.") from e
    return _public(entry)


_TEMP_PREFIX = ".tmp-"
_TEMP_MAX_AGE = 86400  # file tạm đang ghi luôn mới hơn thế này


def remove_stale_files(folder: Path, pattern: str) -> int:
    """Xoá file tạm cũ quá 1 ngày mà app để lại khi bị tắt giữa chừng; trả số file."""
    cutoff = time.time() - _TEMP_MAX_AGE
    removed = 0
    for old in folder.glob(pattern):
        try:
            if old.is_file() and old.stat().st_mtime < cutoff:
                old.unlink()
                removed += 1
        except OSError:
            pass  # đang bị giữ: để lần sau
    return removed


def remove_stale_temp() -> int:
    return remove_stale_files(history_dir(), f"{_TEMP_PREFIX}*")


def new_temp_path(suffix: str = ".wav") -> Path:
    """File tạm NẰM TRONG thư mục lịch sử, để ``add_file`` chỉ cần đổi tên (cùng ổ
    đĩa) thay vì chép lại cả trăm MB."""
    d = history_dir()
    d.mkdir(parents=True, exist_ok=True)
    remove_stale_temp()
    return d / f"{_TEMP_PREFIX}{uuid.uuid4().hex}{suffix}"


def add_file(src: Path, *, text: str, voice_id: str = "", voice_name: str = "",
             duration_seconds: float = 0.0, fmt: str = "wav", mode: str = "tts",
             subtitles: Optional[str] = None, segments: Optional[dict] = None,
             speed: Optional[float] = None, model: Optional[str] = None) -> dict:
    """Như ``POST /api/history`` nhưng nhận file audio đã có trên đĩa (backend vừa
    tạo) và CHUYỂN nó vào lịch sử - không đọc vào RAM, không giới hạn 300 MB.

    ``segments``: vị trí từng câu (xem ``replace_segment``); có thì mục sửa được từng câu.
    ``speed``, ``model``: giao diện dựa vào đó để biết giọng này đọc nhanh hay chậm."""
    src = Path(src)
    entry = _new_entry(text, voice_id, voice_name, duration_seconds, fmt, mode, subtitles,
                       src.stat().st_size)
    if speed is not None and model:
        entry.update(speed=float(speed), model=str(model)[:200])
    return _store(entry, lambda target: os.replace(src, target), subtitles, segments)


# ---------------------------------------------------------------------------
# Sửa từng câu: bài dài sai một câu thì đọc lại riêng câu đó rồi ghép vào file,
# không phải tạo lại cả bài. <tên>.segments.json ghi:
#   {"version": 1, "sample_rate", "model", "voice_id", "speed", "temperature",
#    "language", "use_dict", "segments": [{"text", "start", "end"}]}
# start/end là chỉ số MẪU của phần giọng nói của câu (khoảng lặng giữa các câu nằm
# ngoài). Thay một câu chỉ đổi đoạn [start, end); các câu sau dời theo độ chênh.
# ---------------------------------------------------------------------------
_PREVIEW_RE = re.compile(r"^[0-9a-f]{32}$")


def _editable(entry_id: str) -> tuple:
    entry = _get(entry_id)
    if not entry.get("editable") or entry.get("format") != "wav":
        raise HTTPException(status_code=409, detail='Bản này không sửa từng câu được, vì lúc tạo chưa bật "Cho phép sửa từng câu".')
    try:
        meta = json.loads(_segments_path(entry).read_text(encoding="utf-8"))
        segs = meta["segments"]
        if not isinstance(segs, list):
            raise ValueError("segments")
    except (OSError, ValueError, KeyError, TypeError) as e:
        raise HTTPException(status_code=409, detail="Không đọc được vị trí các câu của bản này.") from e
    return entry, meta


def read_segments(entry_id: str) -> tuple:
    """``(mục, thông tin câu)`` của một mục sửa được; 409 nếu không sửa được."""
    with _lock:
        return _editable(entry_id)


def preview_path(preview_id: str) -> Path:
    """File nghe thử của một câu đọc lại (file tạm trong thư mục lịch sử)."""
    if not _PREVIEW_RE.match(preview_id or ""):
        raise HTTPException(status_code=404, detail="Bản nghe thử đã hết hạn, hãy tạo lại câu này.")
    path = history_dir() / f"{_TEMP_PREFIX}{preview_id}.wav"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Bản nghe thử đã hết hạn, hãy tạo lại câu này.")
    return path


def _segment_srt(segments: list, sr: int) -> str:
    from vieneu_utils.subtitles import to_srt, unit_cues

    cues = []
    for seg in segments:
        cues.extend(unit_cues(seg["text"], seg["start"] / sr, seg["end"] / sr))
    return to_srt(cues)


# Hoàn tác: câu bị thay được cất thành file tạm (tự dọn sau 1 ngày như bản nghe thử),
# ghi trong segments[i]["undo"] = [{"id", "text"}], mới nhất ở cuối.
_UNDO_MAX = 10


def can_undo(seg: dict) -> bool:
    try:
        return preview_path(seg["undo"][-1]["id"]).exists()
    except (KeyError, IndexError, TypeError, HTTPException):
        return False


def undo_segment(entry_id: str, index: int) -> dict:
    """Trả câu ``index`` về bản ngay trước lần thay gần nhất."""
    _, meta = read_segments(entry_id)
    segs = meta["segments"]
    if not 0 <= index < len(segs):
        raise HTTPException(status_code=404, detail="Không có câu này trong bản đã tạo.")
    if not can_undo(segs[index]):
        raise HTTPException(status_code=409, detail="Bản cũ của câu này không còn để hoàn tác.")
    old = segs[index]["undo"][-1]
    return replace_segment(entry_id, index, old["id"], old["text"], undo=True)


def replace_segment(entry_id: str, index: int, preview_id: str, text: str, undo: bool = False) -> dict:
    """Thay câu ``index`` bằng audio nghe thử ``preview_id``; trả mục đã cập nhật.

    Chép file theo từng đoạn ở dạng PCM 16-bit (không đổi mẫu nào ngoài câu được
    thay, không đọc cả bài vào RAM), ghi ra file tạm rồi đổi tên: lỗi giữa chừng
    thì file cũ vẫn nguyên.
    """
    import soundfile as sf

    from apps import ai_label

    src_preview = preview_path(preview_id)
    with _lock:
        entry, meta = _editable(entry_id)
        segs = meta["segments"]
        if not 0 <= index < len(segs):
            raise HTTPException(status_code=404, detail="Không có câu này trong bản đã tạo.")
        audio = _files_of(entry)[0]
        if not audio.exists():
            raise HTTPException(status_code=404, detail="File audio của mục này đã bị xoá.")
        start, end = int(segs[index]["start"]), int(segs[index]["end"])
        tmp = history_dir() / f"{_TEMP_PREFIX}{uuid.uuid4().hex}.wav"
        undo_id = uuid.uuid4().hex
        replaced = False
        backup = history_dir() / f"{_TEMP_PREFIX}{undo_id}.wav"
        try:
            with sf.SoundFile(str(audio)) as fin, sf.SoundFile(str(src_preview)) as fnew:
                sr = fin.samplerate
                if fnew.samplerate != sr:
                    raise HTTPException(status_code=409, detail="Câu đọc lại khác tần số mẫu với bài, hãy tạo lại câu này.")
                if not 0 <= start <= end <= fin.frames:
                    raise HTTPException(status_code=409, detail="Không đọc được vị trí các câu của bản này.")
                with sf.SoundFile(str(tmp), "w", samplerate=sr, channels=fin.channels,
                                  format="WAV", subtype="PCM_16") as fout:
                    ai_label.label(fout)
                    block = sr * 30

                    def copy(f, frames, out=fout):
                        while frames > 0:
                            data = f.read(min(block, frames), dtype="int16")
                            if len(data) == 0:
                                break
                            out.write(data)
                            frames -= len(data)

                    copy(fin, start)
                    if not undo:
                        with sf.SoundFile(str(backup), "w", samplerate=sr, channels=fin.channels,
                                          format="WAV", subtype="PCM_16") as fold:
                            ai_label.label(fold)
                            copy(fin, end - start, fold)
                    new_len = fnew.frames
                    copy(fnew, new_len)
                    fin.seek(end)
                    copy(fin, fin.frames - end)
                    total = fout.frames
            _when_released(audio, lambda: os.replace(tmp, audio), timeout=5.0)
            replaced = True
        except HTTPException:
            raise
        except PermissionError as e:
            raise HTTPException(status_code=409, detail="File audio của bài đang được chương trình khác mở. Hãy đóng chương trình đó rồi thử lại.") from e
        except (OSError, RuntimeError) as e:
            raise HTTPException(status_code=500, detail="Không ghép được câu mới vào bài. Hãy kiểm tra dung lượng ổ đĩa.") from e
        finally:
            tmp.unlink(missing_ok=True)
            if not replaced:
                backup.unlink(missing_ok=True)

        delta = new_len - (end - start)
        entry["text"] = _replace_text(entry["text"], segs, index, text)
        old = segs[index]
        history = old.get("undo") or []
        history = history[:-1] if undo else [*history, {"id": undo_id, "text": old["text"]}][-_UNDO_MAX:]
        segs[index] = {"text": text, "start": start, "end": start + new_len, "undo": history}
        for seg in segs[index + 1:]:
            seg["start"] += delta
            seg["end"] += delta
        size = audio.stat().st_size + _write_json(_segments_path(entry), meta)
        if entry.get("has_subtitles"):
            srt = _segment_srt(segs, sr).encode("utf-8")
            (history_dir() / f"{_stem(entry)}.srt").write_bytes(srt)
            size += len(srt)
        entry["duration_seconds"] = total / sr
        entry["size"] = size
        _save([entry if e["id"] == entry_id else e for e in _load()])
        try:
            _when_released(src_preview, lambda: src_preview.unlink(missing_ok=True), timeout=1.0)
        except OSError:
            pass   # đã ghép xong; file tạm cũ được dọn sau
    return _public(entry)


def _replace_text(full: str, segs: list, index: int, text: str) -> str:
    """Thay chữ câu ``index`` trong văn bản của mục (gọi TRƯỚC khi ghi câu mới vào
    ``segs``), để "Đưa lại vào khung soạn thảo" ra đúng chữ đang nghe mà vẫn giữ
    thẻ nghỉ và xuống dòng. Câu lặp lại nhiều lần: thay đúng lần xuất hiện thứ k.
    Không tìm thấy (câu ngắn bị gộp qua dòng): giữ nguyên văn bản."""
    old = segs[index]["text"]
    if old == text:
        return full
    nth = sum(1 for s in segs[:index] if s["text"] == old)
    pos = -1
    for _ in range(nth + 1):
        pos = full.find(old, pos + 1)
        if pos < 0:
            return full
    return full[:pos] + text + full[pos + len(old):]


def _audio_path(entry_id: str) -> tuple:
    with _lock:
        entry = _get(entry_id)
    path = _files_of(entry)[0]
    if not path.exists():
        raise HTTPException(status_code=404, detail="File audio của mục này đã bị xoá.")
    return entry, path


def wav_file_to_mp3(src, dst) -> bool:
    """Chuyển WAV -> MP3 theo từng đoạn 30 giây (RAM không phụ thuộc độ dài bài).
    False nếu bản libsndfile không có bộ mã MP3."""
    import soundfile as sf

    from apps import ai_label

    try:
        with sf.SoundFile(str(src)) as fin, sf.SoundFile(
            str(dst), "w", samplerate=fin.samplerate, channels=fin.channels, format="MP3"
        ) as fout:
            ai_label.label(fout)   # thẻ ID3 "tạo bởi AI" - phải đặt trước khi ghi
            for block in fin.blocks(blocksize=fin.samplerate * 30, dtype="float32"):
                fout.write(block)
        return True
    except Exception:
        Path(dst).unlink(missing_ok=True)
        return False


def export_audio(entry_id: str, dest, fmt: str = "wav") -> Path:
    """Ghi audio của mục lịch sử ra ``dest`` (nút Tải WAV/MP3 của bản desktop):
    chép thẳng, hoặc chuyển sang MP3 theo từng đoạn - không qua trình duyệt."""
    entry, path = _audio_path(entry_id)
    dest = Path(dest)
    if fmt == "mp3" and entry.get("format") != "mp3":
        if wav_file_to_mp3(path, dest):
            return dest
        dest = dest.with_suffix(".wav")   # bản libsndfile không có MP3: trả WAV
    shutil.copyfile(path, dest)
    return dest


def _download_headers(entry: dict, fmt: str) -> dict:
    from urllib.parse import quote

    name = f"{_stem(entry)}.{fmt}"
    return {"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}"}


@router.get("/api/history/{entry_id}/audio")
def history_audio(entry_id: str, download: bool = False):
    entry, path = _audio_path(entry_id)
    fmt = "mp3" if entry.get("format") == "mp3" else "wav"
    media = "audio/mpeg" if fmt == "mp3" else "audio/wav"
    headers = _download_headers(entry, fmt) if download else None
    return _AudioResponse(path, media_type=media, headers=headers)


@router.get("/api/history/{entry_id}/mp3")
def history_mp3(entry_id: str):
    """Tải về dạng MP3 (bản chạy trên trình duyệt; bản desktop dùng ``export_audio``)."""
    from starlette.background import BackgroundTask

    entry, path = _audio_path(entry_id)
    if entry.get("format") == "mp3":
        return FileResponse(path, media_type="audio/mpeg", headers=_download_headers(entry, "mp3"))
    tmp = new_temp_path(".mp3")
    try:
        out = export_audio(entry_id, tmp, "mp3")
    except Exception:
        tmp.unlink(missing_ok=True)
        raise
    fmt = out.suffix.lstrip(".")
    return FileResponse(out, media_type="audio/mpeg" if fmt == "mp3" else "audio/wav",
                        headers=_download_headers(entry, fmt),
                        background=BackgroundTask(lambda: out.unlink(missing_ok=True)))


@router.get("/api/history/{entry_id}/subtitles.srt")
def history_subtitles(entry_id: str):
    with _lock:
        entry = _get(entry_id)
    path = history_dir() / f"{_stem(entry)}.srt"
    if not entry.get("has_subtitles") or not path.exists():
        raise HTTPException(status_code=404, detail="Mục này không có phụ đề.")
    return FileResponse(path, media_type="application/x-subrip; charset=utf-8")


def _reveal(path: Path) -> None:
    """Mo trinh quan ly file tai thu muc chua `path`, chon san file do (Windows)."""
    if sys.platform == "win32":
        # Explorer chi hieu dung dang: /select,"duong dan" (duong dan co the co dau
        # cach). Duong dan Windows khong the chua dau ".
        subprocess.Popen(f'explorer /select,"{path}"')
    elif sys.platform == "darwin":
        subprocess.Popen(["open", "-R", str(path)])
    else:
        subprocess.Popen(["xdg-open", str(path.parent)])


@router.post("/api/history/{entry_id}/reveal")
def reveal_history(entry_id: str):
    """Mở thư mục lịch sử trên máy chạy server, chọn sẵn file audio của mục này."""
    with _lock:
        entry = _get(entry_id)
    path = _files_of(entry)[0]
    if not path.exists():
        raise HTTPException(status_code=404, detail="File audio của mục này đã bị xoá.")
    try:
        _reveal(path)
    except OSError as e:
        raise HTTPException(status_code=500, detail="Không mở được thư mục chứa file.") from e
    return {"status": "ok", "path": str(path)}


@router.delete("/api/history/{entry_id}")
def delete_history(entry_id: str):
    with _lock:
        entry = _get(entry_id)
        _save([e for e in _load() if e["id"] != entry_id])
        _remove_files(entry)
    return {"status": "ok"}


@router.delete("/api/history")
def clear_history():
    with _lock:
        entries = _load()
        _save([])
        for e in entries:
            _remove_files(e)
    return {"status": "ok", "deleted": len(entries)}
