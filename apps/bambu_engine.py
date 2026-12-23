"""
Bambu Breeze (Biubiu82, Apache-2.0): 10 giọng tiếng Việt 24 kHz, chạy ONNX trên CPU
hoặc PyTorch trên GPU NVIDIA.

Đọc 9 thứ tiếng bằng cùng 10 giọng (`apps/bambu_text/languages.py`). Tiếng Việt và tiếng Anh
có sẵn; bảy tiếng còn lại cần bộ tách âm cài thêm và nghe còn giọng Việt.

Fine-tune từ Kokoro-82M nên cách dùng giống `apps/kokoro_engine.py`: mỗi giọng là một véc-tơ
256 số, đọc cả câu một lần, cùng chữ thì luôn ra cùng một kết quả. Khác Kokoro ở phần tách âm:
Bambu dùng `sea-g2p` có sẵn trong app (`apps/bambu_text`).

CPU: hai mạng nối nhau, `bambu_bert` hiểu câu, `bambu_synth` ra sóng âm kèm độ dài từng âm. Bỏ
`bambu_denoise` của tác giả vì chỉ dùng khi muốn đổi ngẫu nhiên phong cách.

GPU: cùng kiến trúc Kokoro nên dùng lại `apps/_kokoro_torch`. Tác giả phát hành hai file trọng
số: bản fp16 chỉ có phần để đọc, bản đầy đủ có thêm phần để huấn luyện (app bỏ qua). Cả hai
chạy fp32, vì phép STFT của Kokoro không chạy được fp16.

Cố ý KHÔNG có `add_voice`: mô hình không nhân bản giọng, nên `POST /api/voices/custom` tự trả 400.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Collection, Dict, Iterator, List, Optional, Tuple
from unicodedata import normalize

import numpy as np

from apps.bambu_text import languages as langs
from vieneu_utils.core_utils import V3_GAP_SILENCE, pause_pad_samples

MAX_CHUNK_CHARS = 400
MAX_TOKENS = 510        # bambu_bert nhận tối đa 512 mã, trừ hai mã 0 ở hai đầu
MIN_WORDS = 5           # câu ngắn hơn đọc riêng dễ méo tiếng (ghi chú của tác giả): đọc chung câu bên cạnh
MIN_WORDS_FOREIGN = 3
MAX_CHUNK_CJK = 100     # chữ Trung, Nhật: khoảng 4 mã mỗi chữ

# [cười], <laugh>...: mô hình không có thẻ cảm xúc, để nguyên thì đọc thành chữ.
_TAG_RE = re.compile(r"\[[^\]\n]*\]|<(?:laugh|breath|sigh)>", re.IGNORECASE)
_WRAP_RE = re.compile(r"(?<=[,;，、；])[ \t]*\n[ \t]*(?=\S)")     # xuống dòng sau dấu phẩy: vẫn cùng câu
_SENT_END_RE = re.compile(r"(?<=[.!?…।])\s+|(?<=[。！？；])\s*|\n+")
_ABBR_RE = re.compile(r"(?:^|\s)(?:[A-ZĐ][A-Za-z]{0,3}|[a-z]{1,2})\.$")   # "TP." "ThS." không phải hết câu
_REGIONS = {"Bac": ("North", "Miền Bắc"), "Nam": ("South", "Miền Nam")}
_GENDERS = {"F": ("female", "Nữ"), "M": ("male", "Nam")}
# Mã của dấu câu, khoảng trắng và mã 0 ở hai đầu: chỗ không có tiếng nói.
_SILENT = frozenset({0, 1, 2, 3, 4, 5, 6, *range(9, 17)})


def split_text(text: str, lang: str = "vi") -> List[Tuple[str, str]]:
    """``[(đoạn, loại ranh giới sau nó), ...]``, theo `split_sentences` của tác giả."""
    text = _WRAP_RE.sub(" ", _TAG_RE.sub(" ", normalize("NFC", text or "")).strip())
    cjk = lang in ("zh", "ja")
    min_words = 0 if cjk else MIN_WORDS if lang == "vi" else MIN_WORDS_FOREIGN
    max_chars = MAX_CHUNK_CJK if cjk else MAX_CHUNK_CHARS
    pieces, start = [], 0
    for m in _SENT_END_RE.finditer(text):
        newline = "\n" in m.group()
        if not newline and _ABBR_RE.search(text[max(0, m.start() - 8):m.start()]):
            continue
        pieces.append((text[start:m.start()], "para" if newline else "sentence"))
        start = m.end()
    pieces.append((text[start:], "para"))

    out: List[Tuple[str, str]] = []
    carry = ""
    for piece, boundary in pieces:
        piece = re.sub(r"\s+", " ", f"{carry} {piece}").strip()
        if len(piece.split()) < min_words:
            # Dòng ngắn không có dấu câu (tiêu đề) vẫn phải ngắt khi đọc chung dòng sau.
            carry = _close(piece) if piece else ""
            continue
        carry = ""
        while len(piece) > max_chars:
            cut = max(piece.rfind(c, 0, max_chars) for c in ",，、")
            cut = cut if cut > 0 else piece.rfind(" ", 0, max_chars)
            if cut <= 0:
                break
            out.append((piece[:cut + 1].strip(), "minor"))
            piece = piece[cut + 1:].strip()
        if piece:
            out.append((_close(piece), boundary))
    if carry:
        if out:
            out[-1] = (f"{out[-1][0]} {carry}", "para")
        else:
            out.append((carry, "para"))
    return out


def _close(piece: str) -> str:
    return piece if piece[-1] in ".!?…,;:\"'”’)。！？；，、：」』）।" else piece + "."


def token_chunks(text: str, lang: Optional[str] = "vi",
                 available: Collection[str] = langs.BUILT_IN) -> List[List[int]]:
    """Mã âm của ``text``, cắt đôi ở khoảng trắng nếu quá dài (vd. toàn chữ số)."""
    ids = langs.encode(text, lang, available)
    if len(ids) <= MAX_TOKENS:
        return [ids] if ids else []
    half = len(text) // 2
    cut = text.rfind(" ", 0, half)
    cut = cut if cut > 0 else text.find(" ", half)
    if cut <= 0:        # một "từ" dài bất thường: cắt thẳng dãy mã
        return [ids[i:i + MAX_TOKENS] for i in range(0, len(ids), MAX_TOKENS)]
    return token_chunks(text[:cut], lang, available) + token_chunks(text[cut:], lang, available)


def clean_edges(wav: np.ndarray, frames: np.ndarray, ids: List[int], sr: int = 24_000) -> np.ndarray:
    """Tắt tiếng lạ mà vài giọng phát ra trước từ đầu hoặc sau từ cuối (`audio_tools.py` của
    tác giả). ``frames``: độ dài từng mã, kể cả mã 0 hai đầu. Độ dài audio giữ nguyên."""
    wav = np.array(wav, np.float32).reshape(-1)
    spoken = [k for k, t in enumerate([0, *ids, 0]) if t not in _SILENT]
    step = sr // 200                                            # 5 ms
    n = len(wav) // step
    if not spoken or n < 20:
        return wav
    ends = np.cumsum(frames) * int(round(len(wav) / frames.sum()))
    first, last = int(ends[spoken[0] - 1]) // step, int(ends[spoken[-1]]) // step
    level = 10 * np.log10((wav[:n * step].reshape(n, step) ** 2).mean(axis=1) + 1e-10)
    quiet = level < np.percentile(level, 95) - 30
    fade = np.linspace(1, 0, 2 * step, dtype=np.float32)
    for a in range(last, n - 9):                                # 50 ms lặng đầu tiên sau từ cuối
        if quiet[a:a + 10].all():
            c = (a + 4) * step
            wav[c:c + 2 * step] *= fade
            wav[c + 2 * step:] = 0
            break
    a, b = max(first - 32, 0), min(first, n)                    # chỗ lặng nhất trong 160 ms trước từ đầu
    if b - a > 8:
        c = (a + 2 + int(np.argmin(np.convolve(level[a:b], np.ones(4) / 4, "valid")))) * step
        k = min(2 * step, c)
        wav[c - k:c] *= fade[::-1][2 * step - k:]
        wav[:c - k] = 0
    return wav


# Cấu hình mạng của tác giả (kokoro_config.json, trùng với Kokoro-82M). Bảng ký hiệu nằm ở bambu_text.
_TORCH_CONFIG = {
    "vocab": {}, "n_token": 178, "style_dim": 128, "hidden_dim": 512, "n_layer": 3, "max_dur": 50,
    "dropout": 0.2, "n_mels": 80, "text_encoder_kernel_size": 5,
    "plbert": {"hidden_size": 768, "num_attention_heads": 12, "intermediate_size": 2048,
               "max_position_embeddings": 512, "num_hidden_layers": 12, "dropout": 0.1},
    "istftnet": {"upsample_kernel_sizes": [20, 12], "upsample_rates": [10, 6],
                 "gen_istft_hop_size": 5, "gen_istft_n_fft": 20,
                 "resblock_dilation_sizes": [[1, 3, 5], [1, 3, 5], [1, 3, 5]],
                 "resblock_kernel_sizes": [3, 7, 11], "upsample_initial_channel": 512},
}
_BLOCKS = ("bert", "bert_encoder", "predictor", "decoder", "text_encoder")


def _block_states(weights: Path) -> Dict[str, dict]:
    """Trọng số từng khối từ bản fp16 (.safetensors) hoặc bản đầy đủ (.pth)."""
    if weights.suffix == ".safetensors":
        from safetensors.torch import load_file

        flat = load_file(str(weights))
        return {b: {k[len(b) + 1:]: v.float() for k, v in flat.items() if k.startswith(b + ".")}
                for b in _BLOCKS}
    import torch

    net = torch.load(str(weights), map_location="cpu", weights_only=True, mmap=True)["net"]
    return {b: {k.removeprefix("module."): v for k, v in net[b].items()} for b in _BLOCKS}


def _load_torch(weights: Path, device: str):
    from apps._kokoro_torch.model import KModel

    model = KModel(_TORCH_CONFIG, None)
    for block, state in _block_states(weights).items():
        missing, extra = getattr(model, block).load_state_dict(state, strict=False)
        # Trọng số của InstanceNorm không được lưu vì luôn là 1 và 0, đúng giá trị khởi tạo.
        missing = [k for k in missing if not k.endswith((".norm.weight", ".norm.bias"))]
        if missing or extra:
            raise RuntimeError(f"File trọng số Bambu Breeze không khớp mô hình ({block}).")
    return model.to(device).eval()


class BambuTTS:
    """``model_dir``: thư mục snapshot của BAMBU_REPO. ``weights``: đường dẫn trong đó tới file
    trọng số PyTorch, đọc bằng ``device``; None = ONNX trên CPU. ``languages``: các tiếng đã có bộ
    tách âm trên máy."""

    sample_rate = 24_000

    def __init__(self, model_dir, weights: Optional[str] = None, device: str = "cuda", sessions=None,
                 languages: Collection[str] = langs.BUILT_IN):
        model_dir = Path(model_dir)
        self.languages = {c: n for c, n in langs.NAMES.items() if c in languages}
        self._bert = self._synth = self._model = None
        if weights:
            self.backend, self.device = "pytorch", device
            self._model = _load_torch(model_dir / weights, device)
        else:
            self.backend, self.device = "onnx", "cpu"
            self._bert, self._synth = sessions or self._load_sessions(model_dir)
        self._preset_voices: Dict[str, dict] = {}
        self._styles: Dict[str, np.ndarray] = {}
        self._ids: Dict[str, str] = {}
        # Tác giả xếp giọng hay nhất lên đầu, nên giữ nguyên thứ tự.
        for v in json.loads((model_dir / "voices" / "voices.json").read_text(encoding="utf-8")):
            name = normalize("NFC", v["name"])
            gender, gender_vi = _GENDERS[v["gender"]]
            region, region_vi = _REGIONS[v["region"]]
            self._styles[name] = np.load(
                model_dir / "voices" / f"{v['id']}.npy").astype(np.float32).reshape(1, 256)
            self._ids[v["id"]] = name
            self._preset_voices[name] = {
                "gender": gender, "region": region, "description": f"{gender_vi} · {region_vi}"}
        self._default_voice = next(iter(self._preset_voices))

    @staticmethod
    def _load_sessions(model_dir: Path):
        import onnxruntime as ort

        def load(name):
            opts = ort.SessionOptions()
            opts.intra_op_num_threads = min(max((os.cpu_count() or 2) // 2, 1), 8)
            opts.inter_op_num_threads = 1
            # Hai mạng chạy nối nhau: luồng rảnh phải nghỉ, đừng giành CPU (như zerotts_engine).
            opts.add_session_config_entry("session.intra_op.allow_spinning", "0")
            return ort.InferenceSession(str(model_dir / "onnx" / name), sess_options=opts,
                                        providers=["CPUExecutionProvider"])

        return load("bambu_bert.onnx"), load("bambu_synth.onnx")

    # --- danh sách giọng (cùng kiểu engine VieNeu) ---------------------------------
    def list_preset_voices(self) -> List[tuple]:
        return [(v, v) for v in self._preset_voices]

    def resolve_voice_name(self, name: Optional[str]) -> Optional[str]:
        """Tên hiển thị của giọng (nhận cả mã gốc "vi_nu2_bac"), None nếu không có."""
        if name is None:
            return None
        if name in self._ids:
            return self._ids[name]
        key = normalize("NFC", str(name)).strip().casefold()
        return next((v for v in self._preset_voices if v.casefold() == key), None)

    # --- đọc --------------------------------------------------------------------
    def _speak(self, ids: List[int], style: np.ndarray, speed: float) -> np.ndarray:
        x = np.array([[0, *ids, 0]], dtype=np.int64)
        if self._model is not None:
            wav, frames = self._run_torch(x, style, speed)
            return clean_edges(wav, frames, ids, self.sample_rate)
        bd = self._bert.run(None, {"input_ids": x})[0]
        wav, frames = self._synth.run(None, {
            "input_ids": x, "bd": bd, "style": style, "speed": np.array([speed], np.float32)})[:2]
        return clean_edges(wav, np.asarray(frames).reshape(-1)[:x.shape[1]], ids, self.sample_rate)

    def _run_torch(self, x: np.ndarray, style: np.ndarray, speed: float):
        import torch

        wav, frames = self._model.forward_with_tokens(
            torch.from_numpy(x).to(self.device), torch.from_numpy(style).to(self.device), speed)
        return wav.float().cpu().numpy(), frames.cpu().numpy().reshape(-1)

    def missing_language(self, text: str) -> Optional[str]:
        """Tên thứ tiếng mà ``text`` chủ yếu viết bằng, nếu máy chưa cài bộ tách âm của nó."""
        lang = langs.detect(text)
        return None if lang in self.languages else langs.NAMES[lang]

    def infer_stream(self, text: str, voice: Optional[str] = None, speed: float = 1.0,
                     lang: Optional[str] = None, **_) -> Iterator[np.ndarray]:
        """Không stream từng khung; trả từng câu một để nghe được sớm. ``lang`` None = tự nhận
        theo từng câu, nên văn bản xen câu tiếng Anh vẫn đọc đúng."""
        name = self.resolve_voice_name(voice or self._default_voice)
        if name is None:
            raise ValueError(f"Voice '{voice}' not found")
        previous, gap = None, 0.0
        for chunk, boundary in split_text(text, lang or langs.detect(text or "")):
            for ids in token_chunks(chunk, lang, self.languages):
                wav = self._speak(ids, self._styles[name], float(speed))
                if previous is not None:
                    pad = pause_pad_samples(previous, wav, self.sample_rate, gap)
                    if pad:
                        yield np.zeros(pad, dtype=np.float32)
                yield wav
                previous, gap = wav, V3_GAP_SILENCE["minor"]
            gap = V3_GAP_SILENCE[boundary]

    def infer(self, text: str, voice: Optional[str] = None, speed: float = 1.0,
              lang: Optional[str] = None, **_) -> np.ndarray:
        parts = list(self.infer_stream(text, voice, speed, lang))
        return np.concatenate(parts) if parts else np.zeros(0, dtype=np.float32)

    def close(self) -> None:
        self._bert = self._synth = self._model = None
