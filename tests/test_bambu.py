"""Bambu Breeze: tách âm tiếng Việt, engine với phiên ONNX giả, danh mục, API."""
import json
from unittest.mock import Mock

import numpy as np
import pytest
from fastapi.testclient import TestClient

from apps import bambu_engine as bb
from apps import history_store as hs
from apps import model_catalog
from apps import web_stream as ws
from apps.bambu_text import encode, frontend, languages
from apps.bambu_text.numbers_en import normalize_en

HOP = 600       # số mẫu mỗi khung
SENT = "Hôm nay trời rất đẹp."
# Mã âm do mã gốc của tác giả sinh ra (may_kokoro.tokens.encode_ids).
GOLDEN = {
    "Sáng nay tôi bay sang Pháp, học toán và ăn phở.": [
        61, 26, 146, 112, 16, 56, 43, 144, 52, 16, 7, 57, 144, 52, 16, 44, 43, 144, 52, 16, 61, 26, 144,
        112, 16, 48, 26, 152, 58, 3, 16, 50, 76, 153, 53, 16, 7, 65, 26, 146, 56, 16, 64, 26, 145, 16, 43,
        144, 56, 16, 48, 8, 149, 4],
    "Giá vàng 22/12/2026 tăng 1,5% lên 152 triệu đồng.": [
        68, 26, 146, 16, 64, 26, 145, 112, 16, 112, 43, 145, 52, 16, 50, 26, 144, 52, 16, 55, 28, 144, 52,
        16, 50, 26, 144, 52, 16, 62, 26, 146, 112, 16, 55, 28, 145, 52, 16, 50, 26, 144, 52, 16, 56, 43,
        144, 55, 16, 50, 26, 144, 52, 16, 112, 51, 145, 56, 16, 66, 57, 144, 112, 16, 133, 43, 144, 55, 16,
        50, 26, 144, 52, 16, 55, 28, 144, 52, 16, 61, 43, 146, 65, 16, 7, 43, 144, 112, 16, 55, 57, 153, 7,
        16, 48, 83, 102, 149, 16, 56, 43, 144, 55, 16, 48, 83, 145, 56, 16, 133, 43, 144, 55, 16, 54, 47,
        144, 56, 16, 55, 57, 153, 7, 16, 133, 43, 144, 55, 16, 56, 43, 144, 55, 16, 55, 28, 144, 52, 16, 50,
        26, 144, 52, 16, 133, 30, 151, 65, 16, 79, 57, 145, 112, 4],
    "Mình review ChatGPT và card RTX 3060 (rẻ)!": [
        55, 51, 145, 114, 16, 123, 177, 64, 52, 156, 32, 16, 133, 156, 72, 62, 16, 82, 156, 40, 16, 58, 156,
        40, 16, 62, 156, 40, 16, 64, 26, 145, 16, 53, 156, 34, 123, 46, 16, 156, 34, 123, 16, 62, 156, 40,
        16, 156, 86, 53, 61, 16, 44, 26, 144, 16, 66, 57, 144, 112, 16, 61, 43, 146, 65, 16, 66, 57, 144,
        112, 3, 16, 123, 86, 149, 5],
    "Fansipan cao 3.143 m; H₂O là nước.": [
        48, 26, 144, 56, 16, 61, 51, 144, 16, 58, 43, 144, 112, 16, 53, 26, 144, 65, 16, 44, 26, 144, 16,
        112, 51, 145, 56, 16, 55, 57, 153, 7, 16, 133, 43, 144, 55, 16, 44, 57, 146, 56, 16, 55, 28, 144,
        52, 16, 44, 26, 144, 16, 55, 86, 152, 7, 3, 16, 50, 26, 152, 7, 16, 50, 26, 144, 52, 16, 57, 144,
        16, 54, 26, 145, 16, 56, 28, 152, 45, 4],
}

GOLDEN_EN = [
    81, 83, 16, 61, 156, 138, 56, 16, 102, 68, 16, 156, 138, 58, 1, 16, 44, 156, 25, 16, 81, 83, 16,
    65, 156, 24, 3, 16, 55, 156, 25, 16, 56, 156, 24, 55, 16, 102, 68, 16, 72, 56, 4]


# --- chữ -> mã âm -----------------------------------------------------------------

@pytest.mark.parametrize("text", GOLDEN)
def test_ma_am_giong_ban_goc(text):
    assert encode(text) == GOLDEN[text]


def test_khong_co_gi_de_doc():
    assert encode("") == [] and encode("... !") == []


def test_chu_la_khong_lam_hong_ca_cau():
    assert len(encode("Tôi gặp Søren ở Chişinău.")) > 10
    assert encode("Việt Nam 日本.")


def test_dong_chi_doc_nhu_vieneu():
    assert encode("Đ/c Nguyễn Văn An phát biểu.") == encode("Đồng chí Nguyễn Văn An phát biểu.")


def test_tieng_viet_khong_dau_khong_doc_kieu_anh():
    words = {w.text: w.lang for w in frontend._words("Sáng nay tôi bay sang Pháp dự ChatGPT meeting.")}
    assert words["bay"] == words["sang"] == "vi"
    assert words["meeting"] == "en"


# --- chín thứ tiếng ---------------------------------------------------------------

def test_tieng_anh_giong_ban_goc():
    assert languages.encode("The sun is up; by the way, my name is An.", "en") == GOLDEN_EN


@pytest.mark.parametrize("text, spoken", [
    ("I paid $1,250.50 for 3 tickets & more.",
     "I paid one thousand, two hundred and fifty point five dollars for three tickets and more."),
    ("The 21st, 3rd and 12th: 15% off.", "The twenty-first, third and twelfth: fifteen percent off."),
])
def test_so_tieng_anh(text, spoken):
    assert normalize_en(text) == spoken


@pytest.mark.parametrize("text, lang", [
    ("Hello, how are you doing today my friend?", "en"), (SENT, "vi"),
    ("Toi di hoc bai ngay hom nay", "vi"), ("iPhone 15 Pro Max ra mắt", "vi"),
    ("你好，世界", "zh"), ("これは CIT Voice です", "ja"), ("नमस्ते दुनिया", "hi"),
    ("Tôi học tiếng 中文 nhé", "vi"), ("", "vi"),
])
def test_tu_nhan_tieng(text, lang):
    assert languages.detect(text) == lang


def test_chu_tieng_khac_trong_cau_doc_dung_tieng_do():
    assert languages._runs("Tôi học 你好，世界 đó", "vi") == [
        ("Tôi học ", "vi"), ("你好，世界", "zh"), (" đó", "vi")]
    assert languages._runs("我用 AI Studio 3次。", "zh")[1] == ("AI Studio", "en")
    assert languages._runs("नमस्ते! मैं", "hi") == [("नमस्ते! मैं", "hi")]
    # Chưa cài gói: bỏ qua phần đó, phần còn lại vẫn đọc.
    assert languages.encode("Tôi học 你好 đó") == encode("Tôi học đó")
    assert languages.encode("你好") == []


def test_chia_cau_trung_nhat():
    assert [c for c, _ in bb.split_text("你好。今天很好！", "zh")] == ["你好。", "今天很好！"]
    assert all(len(c) <= bb.MAX_CHUNK_CJK for c, _ in bb.split_text("今天很好，" * 60, "zh"))


def test_bao_thieu_tieng(engine, monkeypatch):
    assert engine.missing_language("你好，世界") == "Tiếng Trung"
    assert engine.missing_language("Tôi học tiếng 中文 nhé") is None
    monkeypatch.setattr(ws, "vieneu", engine)
    with pytest.raises(ws.HTTPException, match="tiếng Trung"):
        ws._require_language("你好，世界")
    ws._require_language(SENT)


def test_goi_ngon_ngu():
    from apps import kokoro_installer as ki

    packs = model_catalog.language_packs(model_catalog.BAMBU_GPU_ID)
    assert [p.code for p in packs] == ["eu", "zh", "ja"]
    assert all(model_catalog.kokoro_pack_downloaded(p) for p in packs)     # không có giọng để tải
    assert {p.deps for p in packs} - {""} <= set(ki.PACK_PACKAGES)
    assert model_catalog.language_packs(model_catalog.ZEROTTS_ID) == ()


@pytest.mark.parametrize("code, calls", [("eu", ["base"]), ("ja", ["bambu-ja"])])
def test_cai_goi_khong_tai_giong(monkeypatch, code, calls):
    from apps import kokoro_installer as ki
    from apps import model_downloader as md

    done = []
    monkeypatch.setattr(ki, "install_deps", lambda **_: done.append("base"))
    monkeypatch.setattr(ki, "install_pack", lambda c, **_: done.append(c))
    monkeypatch.setattr(model_catalog, "is_downloaded", lambda _: True)
    monkeypatch.setattr(md, "_snapshot_download", Mock(side_effect=AssertionError))
    spec = model_catalog.get(model_catalog.BAMBU_ID)
    pack = next(p for p in model_catalog.language_packs(spec.id) if p.code == code)
    md._chay_pack(spec, pack, True, done.append)
    assert done == [*calls, spec.id] and md.get_state()["state"] == "ready"


def test_nghe_thu_theo_tieng(engine, monkeypatch):
    monkeypatch.setattr(ws, "vieneu", engine)
    monkeypatch.setattr(ws, "current_model_info", {
        "name": model_catalog.BAMBU_ID, "primary_language": "vi",
        "languages": [{"code": c, "name": n} for c, n in engine.languages.items()]})
    assert ws._preview_text(None, "An Nhiên") == (ws.VOICE_PREVIEW_TEXT, {"lang": "vi"})
    assert ws._preview_text("ja", "An Nhiên") == (ws.VOICE_PREVIEW_TEXT, {"lang": "vi"})
    text, lang = ws._preview_text("en", "An Nhiên")
    assert text.startswith("Hello") and lang == {"lang": "en"}


# --- chia câu ---------------------------------------------------------------------

def test_cau_ngan_doc_chung_cau_ben_canh():
    assert bb.split_text(f"Chiều rồi. {SENT} Vâng ạ.") == [(f"Chiều rồi. {SENT} Vâng ạ.", "para")]
    assert bb.split_text("Chương một\n" + SENT) == [("Chương một. " + SENT, "para")]
    assert bb.split_text("Vâng ạ.") == [("Vâng ạ.", "para")]


def test_ranh_gioi_cau_doan_va_viet_tat():
    assert bb.split_text(f"{SENT} {SENT}\n{SENT}") == [(SENT, "sentence"), (SENT, "para"), (SENT, "para")]
    assert len(bb.split_text("Tôi sống ở TP. Hồ Chí Minh từ nhỏ.")) == 1


def test_bo_the_cam_xuc():
    assert bb.split_text("[cười] Hôm nay <laugh> trời rất đẹp.") == [(SENT, "para")]
    assert bb.split_text("[cười]\n\n") == []


def test_cau_dai_cat_o_dau_phay():
    chunks = bb.split_text("một hai ba bốn năm, " * 60)
    assert len(chunks) > 1 and all(len(c) <= bb.MAX_CHUNK_CHARS for c, _ in chunks)
    assert {b for _, b in chunks[:-1]} == {"minor"}


def test_khong_vuot_gioi_han_cua_mo_hinh():
    """Chữ số ngắn trên giấy nhưng đọc lên rất dài."""
    text = "987654321 " * 39
    parts = bb.token_chunks(text)
    assert len(parts) > 1 and all(0 < len(p) <= bb.MAX_TOKENS for p in parts)


# --- engine -----------------------------------------------------------------------

class _Session:
    def __init__(self, fn):
        self.fn, self.calls = fn, []

    def run(self, _outputs, feeds):
        self.calls.append(feeds)
        return self.fn(feeds)


def _synth(feeds):
    """Mỗi mã một khung; mã 0 và dấu câu im lặng, âm thì có tiếng."""
    ids = feeds["input_ids"][0]
    loud = np.repeat([0.0 if i in bb._SILENT else 0.3 for i in ids], HOP)
    return [(loud * np.sin(np.arange(len(loud)) / 5))[None].astype(np.float32),
            np.ones((1, len(ids)), np.float32)]


@pytest.fixture
def engine(tmp_path):
    voices = [("vi_nu2_bac", "An Nhiên", "F", "Bac"), ("vi_nam7_nam", "Anh Khoa", "M", "Nam")]
    (tmp_path / "voices").mkdir()
    for i, (vid, *_) in enumerate(voices):
        np.save(tmp_path / "voices" / f"{vid}.npy", np.full(256, i + 1.0))
    (tmp_path / "voices" / "voices.json").write_text(json.dumps(
        [dict(zip(("id", "name", "gender", "region"), v)) for v in voices]), encoding="utf-8")
    return bb.BambuTTS(tmp_path, sessions=(_Session(lambda f: [np.zeros((1, 1))]), _Session(_synth)))


def test_dau_vao_mo_hinh(engine):
    wav = engine.infer(SENT, voice="Anh Khoa", speed=1.2)
    feeds = engine._synth.calls[0]
    assert feeds["input_ids"].tolist() == [[0, *encode(SENT), 0]]
    assert feeds["style"].shape == (1, 256) and np.all(feeds["style"] == 2.0)
    assert feeds["speed"].tolist() == pytest.approx([1.2])
    assert wav.dtype == np.float32 and len(wav) == (len(encode(SENT)) + 2) * HOP


def test_stream_tung_cau_giong_het_infer(engine):
    text = f"{SENT} {SENT}"
    parts = list(engine.infer_stream(text))
    assert len(parts) == 3      # câu, nghỉ, câu
    assert not parts[1].any()
    assert np.array_equal(np.concatenate(parts), engine.infer(text))
    assert engine.infer("[cười]").size == 0


def test_tat_tieng_la_o_hai_dau():
    ids = [44, 43, 4]
    frames = np.array([20, 10, 10, 5, 20], np.float32)
    wav = np.zeros(int(frames.sum()) * HOP, np.float32)
    said = slice(20 * HOP, 40 * HOP)
    wav[said] = 0.3 * np.sin(np.arange(20 * HOP) / 5)
    wav[2 * HOP:3 * HOP] = wav[-3 * HOP:-2 * HOP] = 0.1
    out = bb.clean_edges(wav, frames, ids)
    assert len(out) == len(wav) and np.array_equal(out[said], wav[said])
    assert not out[:10 * HOP].any() and not out[-10 * HOP:].any()


def test_giong(engine):
    assert [v for v, _ in engine.list_preset_voices()] == ["An Nhiên", "Anh Khoa"]
    assert engine.resolve_voice_name("anh khoa") == engine.resolve_voice_name("vi_nam7_nam") == "Anh Khoa"
    assert engine.resolve_voice_name("Hải Đăng") is None and engine.resolve_voice_name(None) is None
    assert not hasattr(engine, "add_voice")
    with pytest.raises(ValueError):
        engine.infer(SENT, voice="Ai đó")


# --- danh mục và API --------------------------------------------------------------

def test_danh_muc():
    spec = model_catalog.get(model_catalog.BAMBU_ID)
    assert spec in model_catalog.MODELS and not spec.supports_cloning and spec.sample_rate == 24_000
    assert not any("denoise" in f for f in model_catalog.bambu_files(spec.id))


@pytest.mark.parametrize("model_id", list(model_catalog.BAMBU_WEIGHTS))
def test_danh_muc_gpu(model_id):
    spec = model_catalog.get(model_id)
    assert spec in model_catalog.MODELS and spec.device == "cuda" and "GPU" in spec.name
    assert set(spec.requires) == {"torch", "cuda"}
    files = model_catalog.bambu_files(model_id)
    assert model_catalog.BAMBU_WEIGHTS[model_id] in files and not any(f.startswith("onnx") for f in files)


def test_gpu_dung_chung_cach_doc(engine):
    """Đường PyTorch chỉ thay bước suy luận: cùng đầu vào, cùng cách cắt hai đầu."""
    cpu = engine.infer(SENT, voice="Anh Khoa", speed=1.2)
    calls = []

    def run_torch(x, style, speed):
        calls.append((x.tolist(), float(style[0, 0]), speed))
        wav, frames = _synth({"input_ids": x})
        return wav[0], frames[0]

    engine._model, engine._run_torch = object(), run_torch
    assert np.array_equal(engine.infer(SENT, voice="Anh Khoa", speed=1.2), cpu)
    assert calls == [([[0, *encode(SENT), 0]], 2.0, 1.2)]


def test_nap_gpu_can_card(monkeypatch):
    monkeypatch.setattr(ws, "cuda_is_available", lambda: False)
    with pytest.raises(RuntimeError, match="GPU NVIDIA"):
        ws._load_model_instance(model_catalog.BAMBU_GPU_ID, "auto")


@pytest.mark.parametrize("model_id", model_catalog.BAMBU_IDS)
def test_nap_dung_engine(engine, monkeypatch, model_id):
    """Tên có chữ "GPU" nên phải rẽ nhánh trước VieNeu GPU."""
    loaded = []
    monkeypatch.setattr(ws, "_bambu_dir", lambda _: "model")
    monkeypatch.setattr(bb, "BambuTTS", lambda *a, **_: loaded.append(a) or engine)
    monkeypatch.setattr(ws, "cuda_is_available", lambda: True)
    monkeypatch.setattr(ws, "gpu_name", lambda: "card")
    monkeypatch.setattr(ws, "_remember_model", Mock())
    monkeypatch.setattr(ws, "vieneu", None)
    monkeypatch.setattr(ws, "current_model_info", {})
    ws.load_model_instance(model_id)
    assert loaded == [("model", model_catalog.BAMBU_WEIGHTS.get(model_id))]
    assert ws.vieneu is engine and ws.current_model_info["supports_seed"] is False
    assert ws.current_model_info["primary_language"] == "vi"
    assert ws._reads_vietnamese()       # từ điển phát âm phải áp dụng


def test_api(engine, tmp_path, monkeypatch):
    monkeypatch.setattr(hs, "history_dir", lambda: tmp_path / "history")
    monkeypatch.setattr(ws, "vieneu", engine)
    monkeypatch.setattr(ws, "model_status", {"state": "ok", "message": "Sẵn sàng"})
    monkeypatch.setattr(ws, "current_model_info", {
        "name": model_catalog.BAMBU_ID, "sample_rate": 24_000,
        "supports_emotions": False, "supports_seed": False})
    api = TestClient(ws.app)
    health = api.get("/health").json()
    assert not (health["supports_cloning"] or health["supports_emotions"] or health["supports_seed"])
    assert [(v["id"], v["gender"], v["region"]) for v in api.get("/voices").json()] == [
        ("An Nhiên", "female", "North"), ("Anh Khoa", "male", "South")]
    assert api.post("/api/tts/generate", json={"text": SENT, "voice_id": "Anh Khoa"}).status_code == 200
    assert api.post("/api/tts/generate", json={"text": SENT, "voice_id": "Hải Đăng"}).status_code == 400
    assert len(api.get("/stream", params={"text": SENT}).content) > 1000
