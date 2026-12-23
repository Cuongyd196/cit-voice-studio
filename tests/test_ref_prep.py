"""apps/ref_prep.py: chọn đoạn mẫu nhân bản theo chỗ ngắt hơi, rút lặng, chuẩn hoá."""
from unittest.mock import Mock

import numpy as np

from apps.ref_prep import prepare_reference

SR = 16_000


def _tone(seconds, amp=0.2, f=180.0):
    t = np.arange(int(seconds * SR)) / SR
    # Biên độ dao động theo "tiếng" (~5 tiếng/giây), như giọng nói thật.
    env = 0.6 + 0.4 * np.abs(np.sin(2 * np.pi * 2.5 * t))
    return (amp * env * np.sin(2 * np.pi * f * t)).astype(np.float32)


def _silence(seconds, noise=0.0005, seed=0):
    rng = np.random.default_rng(seed)
    return (noise * rng.standard_normal(int(seconds * SR))).astype(np.float32)


def _speech_spans(wav, thr=0.02):
    hop = int(0.01 * SR)
    loud = np.array([np.abs(wav[i:i + hop]).max() > thr for i in range(0, len(wav) - hop, hop)])
    d = np.diff(np.concatenate([[0], loud.astype(int), [0]]))
    return list(zip(np.flatnonzero(d == 1) / 100, np.flatnonzero(d == -1) / 100))


def test_long_pauses_are_shortened():
    wav = np.concatenate([_silence(0.5), _tone(2), _silence(2.0), _tone(2), _silence(0.5)])
    out, info = prepare_reference(wav, SR)
    assert info.output_seconds < 4.8          # 2 + 2 giây tiếng + lặng ngắn + đệm
    assert info.output_seconds > 4.0
    assert len(_speech_spans(out)) == 2


def test_window_ends_at_a_pause_not_mid_phrase():
    # Ba cụm 3 giây cách nhau 0,6 giây: cắt cứng 8 giây sẽ đứt giữa cụm thứ ba.
    wav = np.concatenate([_tone(3), _silence(0.6), _tone(3), _silence(0.6), _tone(3)])
    out, info = prepare_reference(wav, SR, max_seconds=7.8)
    assert info.output_seconds <= 7.8
    spans = _speech_spans(out)
    assert len(spans) == 2                     # hai cụm trọn vẹn
    assert all(b - a > 2.8 for a, b in spans)


def test_continuous_speech_cut_at_low_energy_point():
    wav = _tone(12)
    out, info = prepare_reference(wav, SR, max_seconds=7.8)
    assert 6.0 < info.output_seconds <= 7.8


def test_loudness_normalised_and_peak_limited():
    quiet = np.concatenate([_silence(0.3, noise=1e-5), _tone(4, amp=0.003), _silence(0.3, noise=1e-5)])
    out, info = prepare_reference(quiet, SR)
    assert "quiet" in info.warnings
    assert 0.05 < np.abs(out).max() <= 0.9


def test_warnings_short_noisy_clipping():
    short = np.concatenate([_silence(1), _tone(1.5), _silence(1)])
    assert "too_short" in prepare_reference(short, SR)[1].warnings

    noisy = _tone(5) + _silence(5, noise=0.08)
    assert "noisy" in prepare_reference(noisy, SR)[1].warnings

    clipped = np.clip(_tone(5, amp=2.0), -1, 1)
    assert "clipping" in prepare_reference(clipped, SR)[1].warnings


def test_clean_clip_has_no_warnings():
    wav = np.concatenate([_silence(0.3), _tone(3), _silence(0.4), _tone(3), _silence(0.3)])
    assert prepare_reference(wav, SR)[1].warnings == []


def test_no_window_mode_keeps_everything():
    wav = np.concatenate([_tone(6), _silence(1.0), _tone(6)])
    _out, info = prepare_reference(wav, SR, max_seconds=None)
    assert info.output_seconds > 12.0


def test_silence_only_is_returned_with_warning():
    out, info = prepare_reference(_silence(3, noise=0.0), SR)
    assert "no_speech" in info.warnings or "too_short" in info.warnings
    assert len(out) > 0


def test_stereo_input():
    mono = np.concatenate([_tone(3), _silence(0.5), _tone(3)])
    out, info = prepare_reference(np.stack([mono, mono], axis=1), SR)
    assert out.ndim == 1 and info.output_seconds > 6


# ---------------------------------------------------------------------------
# API nhân bản: đoạn mẫu được chuẩn bị trước khi đưa vào engine
# ---------------------------------------------------------------------------

def _post_clone(client, wav, sr=SR):
    import io

    import soundfile as sf
    from apps import terms

    buf = io.BytesIO()
    sf.write(buf, wav, sr, format="WAV")
    return client.post("/api/voices/custom", data={
        "name": "Giọng thử", "rights_confirmed": "true",
        "rights_version": terms.TERMS_VERSION, "input_source": "file",
    }, files={"ref_audio": ("mau.wav", buf.getvalue(), "audio/wav")})


def _clone_api(tmp_path, monkeypatch, model="VieNeu-TTS-v3-Turbo (int8)"):
    import soundfile as sf
    from fastapi.testclient import TestClient

    from apps import web_stream as ws

    seen = {}

    def add_voice(name, path, **kw):
        seen["seconds"] = sf.info(path).duration
        return name

    fake = Mock(spec=["add_voice", "_preset_voices"])
    fake._preset_voices = {}
    fake.add_voice.side_effect = add_voice
    monkeypatch.setattr(ws, "vieneu", fake)
    monkeypatch.setattr(ws, "model_status", {"state": "ok", "message": "Sẵn sàng"})
    monkeypatch.setattr(ws, "current_model_info", {"name": model, "sample_rate": 48_000})
    monkeypatch.setattr(ws, "_custom_voices_path", lambda: tmp_path / "voices.json")
    return TestClient(ws.app), seen


def test_api_clone_uses_prepared_window(tmp_path, monkeypatch):
    client, seen = _clone_api(tmp_path, monkeypatch)
    wav = np.concatenate([_tone(3), _silence(0.6), _tone(3), _silence(0.6), _tone(3)])
    r = _post_clone(client, wav)
    assert r.status_code == 200, r.text
    assert seen["seconds"] <= 7.8                  # trước đây engine nhận nguyên 10,2 giây
    assert r.json()["reference"]["warnings"] == []


def test_api_clone_reports_warnings(tmp_path, monkeypatch):
    client, _seen = _clone_api(tmp_path, monkeypatch)
    r = _post_clone(client, np.clip(_tone(5, amp=2.0), -1, 1))
    assert r.status_code == 200
    assert "clipping" in r.json()["reference"]["warnings"]


def test_api_clone_nano_keeps_long_reference(tmp_path, monkeypatch):
    client, seen = _clone_api(tmp_path, monkeypatch, model="VieNeu-TTS-v3-Nano (preview)")
    wav = np.concatenate([_tone(6), _silence(0.5), _tone(6)])
    assert _post_clone(client, wav).status_code == 200
    assert seen["seconds"] > 12.0


def test_api_clone_survives_prep_failure(tmp_path, monkeypatch):
    from apps import ref_prep

    client, seen = _clone_api(tmp_path, monkeypatch)
    monkeypatch.setattr(ref_prep, "prepare_reference", Mock(side_effect=RuntimeError("hỏng")))
    wav = np.concatenate([_tone(5), _silence(0.5), _tone(4)])
    r = _post_clone(client, wav)
    assert r.status_code == 200 and r.json()["reference"] is None
    assert seen["seconds"] > 9.0                   # dùng nguyên file như trước
