"""ZeroTTS: engine với phiên ONNX giả, danh mục, API."""
import json
from types import SimpleNamespace
from unittest.mock import Mock

import numpy as np
import pytest
from fastapi.testclient import TestClient

from apps import history_store as hs
from apps import model_catalog
from apps import web_stream as ws
from apps import zerotts_engine as zt

FRAME = 10          # số mẫu mỗi khung của bộ giải mã giả
DIM, HEADS, BOOKS = 8, 2, 4


class _Session:
    def __init__(self, fn, outputs=()):
        self.fn, self.calls, self.outputs = fn, [], outputs

    def run(self, _outputs, feeds):
        self.calls.append(feeds)
        return self.fn(feeds)

    def get_outputs(self):
        return [SimpleNamespace(name=n) for n in self.outputs]


@pytest.fixture
def engine(tmp_path, monkeypatch):
    """Mô hình giả: báo hết câu ở khung thứ ``engine.stop_at``."""
    (tmp_path / "config.json").write_text(json.dumps({
        "num_codebooks": BOOKS, "codebook_size": 16, "d_model": DIM, "n_heads": HEADS, "n_layers": 1}))
    (tmp_path / "codec_browser_onnx_meta.json").write_text(json.dumps(
        {"streaming_decode": {"transformer_offsets": [], "attention_caches": []}}))
    voices = [("a", "Mai Chi", "nữ"), ("b", "Gia Huy", "nam"), ("c", "Quang Minh", "nam")]
    (tmp_path / "voices").mkdir()
    for i, (slug, _, _) in enumerate(voices):
        (tmp_path / "voices" / slug).mkdir()
        np.savez(tmp_path / "voices" / slug / "voice.npz", voice_emb=np.full((1, 3, DIM), i + 1.0))
    (tmp_path / "voices" / "index.json").write_text(json.dumps({"voices": [
        {"name": s, "display_name": d, "gender": g, "tags": [g, "trẻ"]} for s, d, g in voices]}), encoding="utf-8")
    monkeypatch.setattr("tokenizers.Tokenizer.from_file", lambda _: SimpleNamespace(
        encode=lambda text: SimpleNamespace(ids=[ord(c) % 50 + 8 for c in text])))

    def frame(feeds):
        ended = len(step.calls) - engine.first >= engine.stop_at and not feeds["forbid_eoa"][0]
        return [np.array([ended]), (feeds["audio_random_u"] * 16).astype(np.int64)]

    def encode(feeds):
        engine.first = len(step.calls) + 1
        return [None, np.ones(feeds["text_ids"].shape, bool), np.zeros((1, 1, DIM)), np.zeros(1)]

    def advance(feeds):
        n = feeds["new_pos"].shape[1]
        return [np.zeros((1, n, DIM)), feeds["packed_kv"], np.ones((1, n), bool)]

    def decode(feeds):
        codes = feeds["audio_codes"][0]
        wav = np.repeat(0.1 + codes[:, 0] / 100, FRAME)
        return [np.stack([wav, wav])[None], np.array([len(wav)])]

    step = _Session(advance)
    engine = zt.ZeroTTS(tmp_path, tmp_path, sessions=(
        _Session(encode), step, _Session(frame), _Session(decode, ("audio", "audio_lengths"))))
    engine.stop_at = 60
    return engine


# --- chữ -------------------------------------------------------------------------

def test_bo_the_cam_xuc_va_chuan_hoa_dau_cau():
    assert zt.split_text("Chào [cười] bạn; khoẻ không?\nTạm biệt…") == [
        ("Chào bạn, khoẻ không?", "para"), ("Tạm biệt.", "para")]
    assert zt.split_text("[cười]\n\n...") == []


def test_giu_nguyen_so_va_phan_tram():
    assert zt.clean_chunk("Giá 1.250.000 đồng, giảm 50%") == "Giá 1.250.000 đồng, giảm 50%."


@pytest.mark.parametrize("text, expected", [
    ("Xin chào các bạn! Mời vào.", "Xin chào các bạn. Mời vào."),
    ("Tuyệt vời!!!", "Tuyệt vời."), ("Thật à!? Ừ.", "Thật à? Ừ."), ("Dài 3.5 mét!", "Dài 3.5 mét."),
])
def test_bo_dau_cham_than_de_khong_len_giong(text, expected):
    assert zt.clean_chunk(text) == expected


def test_van_ban_dai_chia_doan_vua_mot_lan_doc():
    chunks = [c for c, _ in zt.split_text("Một câu dài vừa phải để thử việc chia đoạn văn bản. " * 20)]
    assert len(chunks) > 1 and all(len(c) <= zt.MAX_CHUNK_CHARS + 1 for c in chunks)


# --- engine ----------------------------------------------------------------------

def test_doc_het_cau_thi_dung_va_giai_ma_tung_khuc(engine):
    wav = engine.infer("Xin chào.")
    assert wav.dtype == np.float32
    assert len(wav) == (engine.stop_at + zt._TAIL_FRAMES) * FRAME
    assert [c["audio_codes"].shape[1] for c in engine.sess_codec_step.calls] == [24, 24, 13]


def test_vi_tri_khung_bat_dau_sau_khoi_giong(engine):
    engine.infer("Xin chào.", voice="Gia Huy")
    cold, first, second = engine._step.calls[:3]
    assert cold["new_pos"].tolist() == [[0, 1, 2, 3]]
    assert cold["new_bidirectional"].tolist() == [[True, True, True, False]]
    assert np.all(cold["external_embed"][0, :3] == 2.0)  # đúng giọng đã chọn
    assert first["new_pos"].tolist() == [[4]] and second["new_pos"].tolist() == [[5]]


def test_mo_hinh_khong_chiu_dung_thi_co_tran(engine):
    engine.stop_at = 10 ** 9
    assert len(engine.infer("Xin chào.")) == zt.max_frames("Xin chào.") * FRAME


def test_stream_ra_som_va_giong_het_infer(engine):
    np.random.seed(1)
    whole = engine.infer("Xin chào.")
    np.random.seed(1)
    parts = list(engine.infer_stream("Xin chào."))
    assert len(parts[0]) == zt._FIRST_BLOCK * FRAME
    assert np.array_equal(np.concatenate(parts), whole)


def _tone(hz, seconds=1.0):
    t = np.arange(int(48_000 * seconds)) / 48_000
    return sum(np.sin(2 * np.pi * hz * k * t) / k for k in range(1, 6)).astype(np.float32)


@pytest.mark.parametrize("ref", sorted(zt.VOICE_PITCH.values()))
@pytest.mark.parametrize("off", [-5, 0, 4])
def test_do_cao_do(ref, off):
    assert zt.pitch_off(_tone(ref * 2 ** (off / 12)), ref) == pytest.approx(off, abs=0.6)


def test_do_cao_do_khong_co_tieng():
    assert zt.pitch_off(np.zeros(48_000, np.float32), 200) is None
    assert zt.pitch_off(np.zeros(10, np.float32), 200) is None


@pytest.mark.parametrize("offs, chosen, tries", [
    ([1], 0, 1), ([5, -1], 1, 2), ([5, 3, -4], 1, 3)])
def test_doan_lech_cao_do_thi_doc_lai(engine, monkeypatch, offs, chosen, tries):
    ref = zt.VOICE_PITCH["Mai Chi"]
    takes = [_tone(ref * 2 ** (o / 12)) for o in offs]
    speak = Mock(side_effect=[[t] for t in takes])
    monkeypatch.setattr(engine, "_speak", speak)
    assert np.array_equal(engine.infer("Xin chào.", voice="Mai Chi"), takes[chosen])
    assert speak.call_count == tries


def test_nghi_giua_hai_doan(engine):
    one, two = len(engine.infer("Xin chào.")), len(engine.infer("Xin chào.\nTạm biệt."))
    assert two - 2 * one == pytest.approx(0.5 * 48_000, abs=0.3 * 48_000)


def test_quang_minh_dung_dau_va_la_mac_dinh(engine):
    assert [v for v, _ in engine.list_preset_voices()] == ["Quang Minh", "Mai Chi", "Gia Huy"]
    assert engine._default_voice == "Quang Minh"


def test_giong(engine):
    assert engine.resolve_voice_name("mai chi") == "Mai Chi"
    assert engine.resolve_voice_name("Hải Đăng") is None
    assert not hasattr(engine, "add_voice")
    with pytest.raises(ValueError):
        engine.infer("Chào", voice="Ai đó")


# --- danh mục và API --------------------------------------------------------------

def test_danh_muc():
    spec = model_catalog.get(model_catalog.ZEROTTS_ID)
    assert spec in model_catalog.MODELS and not spec.supports_cloning
    assert "LICENSE" in model_catalog.ZEROTTS_FILES
    # Bộ giải mã là file đã có trong bộ cài: không được đòi tải thêm.
    assert set(model_catalog.ZEROTTS_CODEC_FILES) <= set(model_catalog.CODEC_FILES)


def test_nap_dung_engine(engine, monkeypatch):
    """Tên có chữ "int8" nên phải rẽ nhánh trước VieNeu int8."""
    monkeypatch.setattr(ws, "_zerotts_dirs", lambda: ("model", "codec"))
    monkeypatch.setattr(zt, "ZeroTTS", lambda *a: engine)
    monkeypatch.setattr(ws, "_remember_model", Mock())
    monkeypatch.setattr(ws, "vieneu", None)
    monkeypatch.setattr(ws, "current_model_info", {})
    ws.load_model_instance(model_catalog.ZEROTTS_ID)
    assert ws.vieneu is engine
    assert ws.current_model_info["name"] == model_catalog.ZEROTTS_ID


@pytest.fixture
def api(engine, tmp_path, monkeypatch):
    monkeypatch.setattr(hs, "history_dir", lambda: tmp_path / "history")
    monkeypatch.setattr(ws, "vieneu", engine)
    monkeypatch.setattr(ws, "model_status", {"state": "ok", "message": "Sẵn sàng"})
    monkeypatch.setattr(ws, "current_model_info", {
        "name": model_catalog.ZEROTTS_ID, "sample_rate": 48_000, "supports_emotions": False})
    return TestClient(ws.app)


def test_api(api):
    health = api.get("/health").json()
    assert health["supports_cloning"] is False and health["supports_emotions"] is False
    voices = api.get("/voices").json()
    assert [(v["id"], v["gender"], v["region"]) for v in voices] == [
        ("Quang Minh", "male", None), ("Mai Chi", "female", None), ("Gia Huy", "male", None)]
    assert api.post("/api/tts/generate", json={"text": "Xin chào.", "voice_id": "Gia Huy"}).status_code == 200
    assert api.post("/api/tts/generate", json={"text": "Xin chào.", "voice_id": "Hải Đăng"}).status_code == 400
    assert len(api.get("/stream", params={"text": "Xin chào."}).content) > 1000
