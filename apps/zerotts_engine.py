"""
ZeroTTS (ZeroWeight AI, MIT): giọng tiếng Việt 48 kHz, chạy ONNX trên CPU.

Chỉ cần `onnxruntime`, `tokenizers`, `numpy` app đã có. Ba mạng của ZeroTTS dùng bản
int8 (model_catalog.ZEROTTS_REPO): bản fp32 gốc chậm hơn cả thời gian phát trên CPU để
bàn. Bộ giải mã MOSS giống hệt từng byte bộ của VieNeu nên dùng chung, không tải lại.

Cách chạy (theo docs/RUNTIME.md và mã MIT của tác giả): chữ -> BPE -> `text_encoder` một
lần -> mỗi khung 80 ms gọi `local_frame_decode` (lấy mã âm thanh) rồi `prefix_step` (khung
kế) -> MOSS giải mã ra sóng âm. Số ngẫu nhiên lấy từ `np.random`, nên
`_tts_infer(seed=...)` của web_stream cố định được kết quả.

Cùng giao diện engine VieNeu mà web_stream dùng. Cố ý KHÔNG có `add_voice`: chưa hỗ trợ
nhân bản giọng, nên `POST /api/voices/custom` tự trả 400.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Dict, Iterator, List, Optional, Tuple
from unicodedata import normalize

import numpy as np

from vieneu._v3_turbo_engine.onnx_runtime_lite import OnnxV3LiteEngine
from vieneu_utils.core_utils import (
    V3_GAP_SILENCE, pack_sentences_into_chunks, pause_pad_samples, split_into_sentences)

# Tác giả khuyên mỗi lần đọc không quá 15 giây, ước 15 ký tự/giây.
MAX_CHUNK_CHARS = 225
_BOS, _EOT = 1, 2
_MIN_FRAMES = 4
_MAX_FRAMES = 500
_TAIL_FRAMES = 1        # giữ một khung sau khi mô hình báo hết câu, không thì cụt âm cuối
_FIRST_BLOCK = 4        # khung; 80 ms mỗi khung
_BLOCK = 24             # giải mã từng khúc ~2 giây: cả đoạn một lần tốn thêm ~1,2 GB RAM

# [cười], <laugh>...: mô hình không có thẻ cảm xúc, để nguyên thì đọc thành chữ.
_TAG_RE = re.compile(r"\[[^\]\n]*\]|<(?:laugh|breath|sigh)>", re.IGNORECASE)
_MID_PUNCT_RE = re.compile(r"[^\w\s\-/.,:?!@\"'%]")
_COMMAS_RE = re.compile(r"\s*(?:,\s*)+")
_SHOUT_RE = re.compile(r"[.!?]*[!?][.!?]*")

# Mỗi đoạn là một lần đọc độc lập, và mô hình hay đọc câu ngắn ("Xin chào các bạn!") cao hơn
# hẳn: câu kế nghe như người khác, trầm đi. Đọc nối tiếp hay hạ temperature không đỡ. Nên đo
# cao độ từng đoạn, lệch quá mức này (nửa cung) thì đọc lại, giữ lần gần giọng chuẩn nhất.
# Đo 8 giọng: câu sau lệch trên 3 nửa cung từ 29% còn 4% số lần, chậm thêm ~15%.
_MAX_PITCH_OFF = 2.0
_TRIES = 3
# Cao độ (Hz, trung vị) của từng giọng khi đọc văn bản thường, đo bằng Praat.
VOICE_PITCH = {
    "Mai Chi": 261, "Bảo Trang": 209, "Kim Oanh": 207, "Hà My": 276,
    "Gia Huy": 101, "Hữu Đức": 100, "Quang Minh": 141, "Tiến Đạt": 153,
}
FIRST_VOICE = "Quang Minh"  # đứng đầu danh sách, cũng là giọng mặc định


def clean_chunk(text: str) -> str:
    """Dấu câu như lúc huấn luyện: dấu lạ ở giữa thành phẩy, cuối đoạn luôn có . hoặc ?

    "!" đổi thành ".": gặp "!" mô hình lên giọng 1-2 nửa cung, xem ``_MAX_PITCH_OFF``."""
    text = re.sub(r"\s+", " ", normalize("NFC", text)).strip()
    text = _SHOUT_RE.sub(lambda m: "?" if "?" in m[0] else ".", text)
    core = re.sub(r"[^\w%]+$", "", text)
    end = next((c for c in reversed(text[len(core):]) if c in ".?"), ".")
    core = _COMMAS_RE.sub(", ", _MID_PUNCT_RE.sub(",", core)).strip(" ,")
    return core + end if core else ""


def split_text(text: str) -> List[Tuple[str, str]]:
    """``[(đoạn, loại ranh giới sau nó), ...]``, mỗi đoạn vừa một lần đọc."""
    out: List[Tuple[str, str]] = []
    for para in _TAG_RE.sub(" ", text or "").splitlines():
        chunks = [c for c in map(clean_chunk, pack_sentences_into_chunks(
            split_into_sentences(para.strip()), MAX_CHUNK_CHARS)) if c]
        out.extend((c, "sentence") for c in chunks[:-1])
        out.extend((c, "para") for c in chunks[-1:])
    return out


def max_frames(text: str) -> int:
    """Trần số khung, phòng khi mô hình không chịu dừng. Chữ số đọc dài hơn chữ cái."""
    digits = sum(c.isdigit() for c in text)
    return min(_MAX_FRAMES, 50 + 2 * len(text) + 12 * digits)


def pitch_off(wav: np.ndarray, ref: float) -> Optional[float]:
    """Cao độ trung vị của ``wav`` (48 kHz) lệch ``ref`` Hz bao nhiêu nửa cung, None nếu không
    đo được. Tự tương quan ở 8 kHz, dò 65-450 Hz."""
    size, hop, rate = 400, 160, 8000
    x = wav[:len(wav) // 6 * 6].reshape(-1, 6).mean(axis=1)
    if len(x) < size:
        return None
    frames = np.lib.stride_tricks.sliding_window_view(x, size)[::hop]
    frames = frames - frames.mean(axis=1, keepdims=True)
    loud = np.sqrt((frames ** 2).mean(axis=1))
    window = np.hanning(size)
    frames = frames[loud > 0.2 * loud.max()] * window
    if not len(frames):
        return None

    def autocorr(a):
        return np.fft.irfft(np.abs(np.fft.rfft(a, 1024)) ** 2)[..., :size]

    ac, win = autocorr(frames), autocorr(window)
    ac = ac / (ac[:, :1] + 1e-9) / (win / win[0] + 1e-3)
    low, high = rate // 450, rate // 65
    mid = ac[:, low:high]
    # Bội của chu kỳ cũng cho đỉnh cao gần bằng: lấy đỉnh đầu tiên, không thì nhầm quãng tám.
    peak = (mid >= ac[:, low - 1:high - 1]) & (mid >= ac[:, low + 1:high + 1])
    peak &= mid > np.maximum(0.5, 0.85 * mid.max(axis=1, keepdims=True))
    voiced = peak.any(axis=1)
    if voiced.sum() <= 5:
        return None
    pitch = rate / np.median(low + peak.argmax(axis=1)[voiced])
    return float(12 * np.log2(pitch / ref))


class ZeroTTS:
    """``model_dir``: thư mục snapshot của ZEROTTS_REPO. ``codec_dir``: của bộ giải mã MOSS."""

    sample_rate = 48_000

    # Cùng bộ giải mã MOSS với VieNeu, nên dùng lại phần giải mã từng khúc của nó.
    _stream_new_state = OnnxV3LiteEngine._stream_new_state
    _stream_decode = OnnxV3LiteEngine._stream_decode

    def __init__(self, model_dir, codec_dir, sessions=None):
        model_dir, codec_dir = Path(model_dir), Path(codec_dir)
        cfg = json.loads((model_dir / "config.json").read_text(encoding="utf-8"))
        self._codebooks = int(cfg["num_codebooks"])
        self._codebook_size = int(cfg["codebook_size"])
        self._dim = int(cfg["d_model"])
        self._kv_shape = (int(cfg["n_layers"]), 2, 1, int(cfg["n_heads"]), 0,
                          self._dim // int(cfg["n_heads"]))

        from tokenizers import Tokenizer
        self._tokenizer = Tokenizer.from_file(str(model_dir / "tokenizer.json"))
        meta = json.loads((codec_dir / "codec_browser_onnx_meta.json").read_text(encoding="utf-8"))
        self._codec_stream_spec = meta["streaming_decode"]
        self._enc, self._step, self._frame, self.sess_codec_step = (
            sessions or self._load_sessions(model_dir, codec_dir))
        self._codec_step_out_names = [o.name for o in self.sess_codec_step.get_outputs()]

        self._preset_voices: Dict[str, dict] = {}
        index = json.loads((model_dir / "voices" / "index.json").read_text(encoding="utf-8"))
        for v in sorted(index["voices"], key=lambda v: v["display_name"] != FIRST_VOICE):
            with np.load(model_dir / "voices" / v["name"] / "voice.npz") as z:
                emb = z["voice_emb"].astype(np.float32)
            self._preset_voices[v["display_name"]] = {
                "gender": "female" if v["gender"] == "nữ" else "male",
                "description": " · ".join(t[:1].upper() + t[1:] for t in v["tags"]),
                "region": None,  # tác giả không công bố vùng miền
                "speaker_emb": emb,
            }
        self._default_voice = next(iter(self._preset_voices))

    @staticmethod
    def _load_sessions(model_dir: Path, codec_dir: Path):
        import onnxruntime as ort

        def load(path, arena=True):
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = min(max((os.cpu_count() or 2) // 2, 1), 8)
            opts.inter_op_num_threads = 1
            opts.enable_cpu_mem_arena = arena
            # Luồng rảnh phải nghỉ, đừng chờ bận: bốn mạng chạy xen kẽ, chờ bận thì luồng của
            # mạng này giành CPU của mạng kia. Đo trên i5-14400F: RTF 0,39 so với 0,80-1,04.
            opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
            return ort.InferenceSession(str(path), sess_options=opts,
                                        providers=["CPUExecutionProvider"])

        return (load(model_dir / "onnx" / "text_encoder.onnx"),
                load(model_dir / "onnx" / "prefix_step.onnx"),
                load(model_dir / "onnx" / "local_frame_decode.onnx"),
                load(codec_dir / "moss_audio_tokenizer_decode_step.onnx", arena=False))

    # --- danh sách giọng (cùng kiểu engine VieNeu) ---------------------------------
    def list_preset_voices(self) -> List[tuple]:
        return [(v, v) for v in self._preset_voices]

    def resolve_voice_name(self, name: Optional[str]) -> Optional[str]:
        if name is None:
            return None
        key = normalize("NFC", str(name)).strip().casefold()
        return next((v for v in self._preset_voices if v.casefold() == key), None)

    # --- đọc --------------------------------------------------------------------
    def _frames(self, text: str, voice: np.ndarray, temperature: float) -> Iterator[np.ndarray]:
        """Mã âm thanh của từng khung 80 ms."""
        ids = np.array([[_BOS, *self._tokenizer.encode(text).ids, _EOT]], dtype=np.int64)
        _, text_valid, soa, cross_kv = self._enc.run(None, {
            "text_ids": ids, "txt_lengths": np.array([ids.shape[1]], dtype=np.int64)})

        # Khối giọng chiếm vị trí 0..V-1, <soa> ở V, khung t ở V + 1 + t. Lệch một vị trí
        # không báo lỗi, chỉ làm giọng kém đi.
        n = voice.shape[1] + 1
        bidirectional = np.ones((1, n), dtype=bool)
        bidirectional[0, -1] = False
        common = {"cross_kv": cross_kv, "text_valid": text_valid}
        hidden, kv, valid = self._step.run(None, {
            "external_embed": np.concatenate([voice, soa.astype(np.float32)], axis=1),
            "use_external_embed": np.ones((1, n), dtype=bool),
            "frame_codes": np.zeros((1, n, self._codebooks), dtype=np.int64),
            "new_pos": np.arange(n, dtype=np.int64)[None],
            "new_valid": np.ones((1, n), dtype=bool),
            "new_bidirectional": bidirectional,
            "packed_kv": np.zeros(self._kv_shape, dtype=np.float32),
            "past_valid": np.zeros((1, 0), dtype=bool), **common})

        sampling = {
            "text_temperature": np.array([1.0], np.float32), "text_topk": np.array([50], np.int64),
            "audio_temperature": np.array([temperature], np.float32),
            "audio_topk": np.array([25], np.int64), "audio_topp": np.array([0.95], np.float32),
            "audio_repetition_penalty": np.array([1.2], np.float32),
            "cfg_scale": np.array([1.0], np.float32),
        }
        one_step = {
            "external_embed": np.zeros((1, 1, self._dim), np.float32),
            "use_external_embed": np.zeros((1, 1), dtype=bool),
            "new_valid": np.ones((1, 1), dtype=bool),
            "new_bidirectional": np.zeros((1, 1), dtype=bool), **common}
        seen = np.zeros((1, self._codebooks, self._codebook_size), dtype=bool)
        tail = None  # đếm ngược số khung giữ lại sau khi mô hình báo hết câu
        for t in range(max_frames(text)):
            ended, codes = self._frame.run(None, {
                "global_hidden": hidden[:, -1, :].astype(np.float32, copy=False),
                "forbid_eoa": np.array([t < _MIN_FRAMES or tail is not None]),
                "seen_mask": seen, **sampling,
                "ctrl_random_u": np.random.random(1).astype(np.float32),
                "audio_random_u": np.random.random((1, self._codebooks)).astype(np.float32)})
            codes = np.asarray(codes, dtype=np.int64)
            if tail is None and bool(np.ravel(ended)[0]):
                tail = _TAIL_FRAMES
            yield codes[0]
            if tail is not None:
                tail -= 1
                if tail <= 0:
                    return
            seen[0, np.arange(self._codebooks), codes[0]] = True
            hidden, kv, valid = self._step.run(None, {
                "frame_codes": codes[:, None, :], "new_pos": np.array([[n + t]], dtype=np.int64),
                "packed_kv": kv, "past_valid": valid, **one_step})

    def _speak(self, text: str, voice: np.ndarray, temperature: float,
               block: int = _BLOCK) -> Iterator[np.ndarray]:
        """Sóng âm của một đoạn. ``block``: số khung của khúc đầu, tăng dần tới ``_BLOCK``."""
        state = self._stream_new_state()
        buffer: List[np.ndarray] = []
        for codes in self._frames(text, voice, temperature):
            buffer.append(codes)
            if len(buffer) >= block:
                yield self._stream_decode(np.stack(buffer), state)
                buffer, block = [], min(block * 2, _BLOCK)
        if buffer:
            yield self._stream_decode(np.stack(buffer), state)

    def _speak_steady(self, text: str, name: str, temperature: float) -> np.ndarray:
        """Đọc một đoạn, đọc lại nếu cao độ lệch xa giọng chuẩn."""
        emb, ref = self._preset_voices[name]["speaker_emb"], VOICE_PITCH.get(name)
        best, best_off = None, float("inf")
        for _ in range(_TRIES):
            wav = np.concatenate(list(self._speak(text, emb, temperature)))
            off = abs((pitch_off(wav, ref) if ref else None) or 0.0)
            if off < best_off:
                best, best_off = wav, off
            if off <= _MAX_PITCH_OFF:
                break
        return best

    def _parts(self, text: str, voice: Optional[str], temperature: float,
               first_block: int, steady: bool) -> Iterator[np.ndarray]:
        name = self.resolve_voice_name(voice or self._default_voice)
        if name is None:
            raise ValueError(f"Voice '{voice}' not found")
        emb = self._preset_voices[name]["speaker_emb"]
        previous, gap = None, 0.0
        for chunk, boundary in split_text(text):
            for wav in ([self._speak_steady(chunk, name, temperature)] if steady
                        else self._speak(chunk, emb, temperature, first_block)):
                if previous is not None and gap:
                    pad = pause_pad_samples(previous, wav, self.sample_rate, gap)
                    if pad:
                        yield np.zeros(pad, dtype=np.float32)
                    gap = 0.0
                yield wav
                previous = wav
            gap, first_block = V3_GAP_SILENCE[boundary], _BLOCK

    def infer_stream(self, text: str, voice: Optional[str] = None, temperature: float = 0.8,
                     **_) -> Iterator[np.ndarray]:
        """Trả âm thanh ngay khi có, khúc đầu chỉ ~0,3 giây. Đã phát thì không đọc lại được,
        nên không giữ cao độ đều như ``infer``."""
        return self._parts(text, voice, temperature, _FIRST_BLOCK, steady=False)

    def infer(self, text: str, voice: Optional[str] = None, temperature: float = 0.8,
              **_) -> np.ndarray:
        parts = list(self._parts(text, voice, temperature, _BLOCK, steady=True))
        return np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)

    def close(self) -> None:
        self._enc = self._step = self._frame = self.sess_codec_step = None
