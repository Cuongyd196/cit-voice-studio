"""Chuẩn bị đoạn mẫu trước khi nhân bản giọng (chỉ numpy, không cần torch/librosa).

VieNeu v3 Turbo / d3 chỉ dùng tối đa 8 giây đầu của mẫu và đặt mã âm thanh của mẫu ngay
trước câu cần đọc (không dùng lời chép của mẫu). Trước đây mẫu bị cắt cứng ở giây thứ 8:
thường đứt giữa một tiếng, nên mô hình "đọc tiếp" từ nửa tiếng đó và câu sinh ra hay
hỏng ở đầu. Khoảng lặng dài trong mẫu cũng ăn mất quỹ 8 giây.

Ở đây:
  1. dò đoạn có tiếng theo năng lượng (ngưỡng theo nền ồn của chính file),
  2. rút khoảng lặng dài còn ``max_pause`` giây,
  3. chọn cửa sổ <= ``max_seconds`` gồm các cụm trọn vẹn, cắt ở chỗ ngắt hơi
     (cụm dài liền mạch hơn cửa sổ: cắt ở chỗ năng lượng thấp nhất, giữa hai tiếng),
  4. chuẩn hoá âm lượng tiếng nói về ``target_dbfs``, chặn đỉnh, làm mềm hai đầu,
  5. trả kèm cảnh báo chất lượng (quá ngắn, ồn, vỡ tiếng, quá nhỏ).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Optional, Tuple

import numpy as np

FRAME_S = 0.02
HOP_S = 0.01


@dataclass
class RefPrepInfo:
    input_seconds: float
    speech_seconds: float
    output_seconds: float
    noise_floor_db: float
    snr_db: float
    clipped_ratio: float
    speech_dbfs: float
    warnings: List[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return {k: (round(v, 2) if isinstance(v, float) else v) for k, v in self.__dict__.items()}


def _frame_db(wav: np.ndarray, sr: int) -> np.ndarray:
    frame, hop = max(1, int(FRAME_S * sr)), max(1, int(HOP_S * sr))
    if len(wav) < frame:
        wav = np.pad(wav, (0, frame - len(wav)))
    n = 1 + (len(wav) - frame) // hop
    idx = np.arange(frame)[None, :] + hop * np.arange(n)[:, None]
    rms = np.sqrt(np.mean(wav[idx] ** 2, axis=1) + 1e-12)
    return 20 * np.log10(rms + 1e-9)


def _runs(mask: np.ndarray) -> List[Tuple[int, int]]:
    """[(đầu, cuối)) của các dải True liên tiếp."""
    if not mask.any():
        return []
    d = np.diff(np.concatenate([[0], mask.astype(np.int8), [0]]))
    return list(zip(np.flatnonzero(d == 1), np.flatnonzero(d == -1)))


def _speech_mask(db: np.ndarray) -> Tuple[np.ndarray, float, float]:
    floor = float(np.percentile(db, 10))
    peak = float(np.percentile(db, 99))
    # Ngưỡng theo khoảng nền-đỉnh: bản ghi sạch (khoảng rộng) ngưỡng cao hơn nền nhiều,
    # bản ghi ồn (khoảng hẹp) ngưỡng sát nền hơn - ngưỡng cố định +10 dB từng bỏ sót
    # gần hết tiếng nói của file ồn.
    thr = floor + float(np.clip(0.3 * (peak - floor), 5.0, 14.0))
    if peak - floor < 6.0:
        # Không có chỗ lặng (đọc liền một mạch, hoặc nền ồn đều): cả file là tiếng nói.
        # Không có nhánh này thì không frame nào vượt ngưỡng và mẫu bị trả nguyên.
        return np.ones_like(db, dtype=bool), floor, peak
    mask = db > thr
    # Lấp lỗ ngắn (< 120 ms, giữa hai tiếng) rồi bỏ đốm ngắn (< 60 ms: tiếng tách, click).
    hop_fill, hop_min = int(0.12 / HOP_S), int(0.06 / HOP_S)
    for a, b in _runs(~mask):
        if 0 < a and b < len(mask) and b - a < hop_fill:
            mask[a:b] = True
    for a, b in _runs(mask):
        if b - a < hop_min:
            mask[a:b] = False
    return mask, floor, peak


def prepare_reference(
    wav: np.ndarray, sr: int, *, max_seconds: Optional[float] = 7.8,
    max_pause: float = 0.25, edge_pad: float = 0.08, target_dbfs: float = -20.0,
    phrase_gap: float = 0.18,
) -> Tuple[np.ndarray, RefPrepInfo]:
    """``(wav đã chuẩn bị, thông tin)``. ``max_seconds=None``: không chọn cửa sổ (Nano
    dùng tới 30 giây), chỉ rút khoảng lặng và chuẩn hoá."""
    wav = np.asarray(wav, dtype=np.float32)
    if wav.ndim > 1:
        wav = wav.mean(axis=1)
    wav = wav - float(np.mean(wav)) if wav.size else wav
    input_s = len(wav) / sr
    clipped = float(np.mean(np.abs(wav) >= 0.99)) if wav.size else 0.0

    db = _frame_db(wav, sr)
    mask, floor, _peak = _speech_mask(db)
    hop = int(HOP_S * sr)
    segs = [(a * hop, min(len(wav), b * hop + int(FRAME_S * sr))) for a, b in _runs(mask)]
    speech_db = float(np.median(db[mask])) if mask.any() else float(np.max(db))
    info = RefPrepInfo(
        input_seconds=input_s, speech_seconds=float(mask.sum() * HOP_S), output_seconds=0.0,
        noise_floor_db=floor, snr_db=speech_db - floor, clipped_ratio=clipped,
        speech_dbfs=speech_db,
    )
    if not segs:
        info.warnings.append("no_speech")
        info.output_seconds = input_s
        return wav, info

    # Gộp thành cụm: hai đoạn cách nhau < phrase_gap là cùng một cụm (ngắt giữa tiếng).
    phrases: List[List[int]] = [list(segs[0])]
    for a, b in segs[1:]:
        if (a - phrases[-1][1]) / sr < phrase_gap:
            phrases[-1][1] = b
        else:
            phrases.append([a, b])

    pause = int(max_pause * sr)

    def assemble(items) -> np.ndarray:
        parts = []
        for i, (a, b) in enumerate(items):
            if i:
                gap = a - items[i - 1][1]
                if gap > pause:   # giữ ``max_pause`` giây lặng thật (nền tự nhiên)
                    mid = items[i - 1][1] + gap // 2
                    parts.append(wav[mid - pause // 2: mid + pause - pause // 2])
                else:
                    parts.append(wav[items[i - 1][1]:a])
            parts.append(wav[a:b])
        return np.concatenate(parts) if parts else np.zeros(0, np.float32)

    def length(items) -> int:
        total = sum(b - a for a, b in items)
        total += sum(min(items[i][0] - items[i - 1][1], pause) for i in range(1, len(items)))
        return total

    pad = int(edge_pad * sr)
    if max_seconds is not None:
        limit = int(max_seconds * sr) - 2 * pad
        best, best_len = None, -1
        for i in range(len(phrases)):
            for j in range(i, len(phrases)):
                n = length(phrases[i:j + 1])
                if n > limit:
                    break
                if n > best_len:
                    best, best_len = phrases[i:j + 1], n
        if best is None or best_len < 0.6 * limit:
            # Một cụm liền mạch dài hơn cửa sổ (đọc không ngắt hơi): lấy cụm dài nhất,
            # cắt ở chỗ năng lượng thấp nhất trong 1,5 giây cuối cửa sổ (giữa hai tiếng).
            a, b = max(phrases, key=lambda p: p[1] - p[0])
            if b - a > limit:
                lo, hi = (a + limit - int(1.5 * sr)) // hop, (a + limit) // hop
                lo = max(lo, a // hop + 1)
                cut = (lo + int(np.argmin(db[lo:hi]))) * hop if hi > lo else a + limit
                b = min(cut, a + limit)
            cand = [[a, b]]
            if best is None or (b - a) > best_len:
                best = cand
        items = best
    else:
        items = phrases

    start = max(0, items[0][0] - pad)
    end = min(len(wav), items[-1][1] + pad)
    items = [list(x) for x in items]
    items[0][0], items[-1][1] = start, end
    out = assemble(items).astype(np.float32)

    # Âm lượng: đưa mức tiếng nói về target_dbfs, chặn đỉnh -1 dBFS.
    gain = 10 ** ((target_dbfs - speech_db) / 20)
    out = out * gain
    peak = float(np.max(np.abs(out))) if out.size else 0.0
    if peak > 0.89:
        out *= 0.89 / peak
    fade = min(int(0.015 * sr), len(out) // 4)
    if fade > 0:
        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        out[:fade] *= ramp
        out[-fade:] *= ramp[::-1]

    info.output_seconds = len(out) / sr
    if info.speech_seconds < 3.0:
        info.warnings.append("too_short")
    if info.snr_db < 15.0:
        info.warnings.append("noisy")
    if clipped > 0.001:
        info.warnings.append("clipping")
    if speech_db < -50.0:
        info.warnings.append("quiet")
    return out, info
