"""CPU-only startup, bounded codec buffers and podcast output."""
import io
import threading
from unittest.mock import Mock

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from apps import history_store, web_stream as ws
from vieneu._v3_turbo_engine.onnx_runtime_lite import OnnxV3LiteEngine
from vieneu.v3turbo import V3TurboVieNeuTTS


def test_onnx_does_not_probe_torch(monkeypatch):
    import builtins
    from vieneu._v3_turbo_engine import onnx_runtime_lite

    original = builtins.__import__

    def no_torch(name, *args, **kwargs):
        if name == "torch":
            pytest.fail("CPU requested a CUDA probe")
        return original(name, *args, **kwargs)

    monkeypatch.setattr(onnx_runtime_lite, "OnnxV3LiteEngine", Mock())
    monkeypatch.setattr(V3TurboVieNeuTTS, "_load_v3_voices", lambda self: None)
    monkeypatch.setattr(V3TurboVieNeuTTS, "_load_repo_voices", lambda self, repo: None)
    monkeypatch.setattr(builtins, "__import__", no_torch)
    assert V3TurboVieNeuTTS(backend="onnx").backend == "onnx"


def test_long_codec_uses_bounded_chunks_and_fresh_state():
    engine = OnnxV3LiteEngine.__new__(OnnxV3LiteEngine)
    engine._ensure_stream_decoder = lambda: True
    engine._stream_new_state = dict
    sizes = []

    def decode(rows, state):
        sizes.append(len(rows))
        assert rows[0, 0] == state.get("offset", 0)
        state["offset"] = int(rows[-1, 0]) + 1
        return rows[:, 0].astype(np.float32)

    engine._stream_decode = decode
    codes = np.arange(121)[:, None]
    for _ in range(2):
        np.testing.assert_array_equal(engine._decode_codes(codes), codes[:, 0])
    assert sizes == ([24] * 5 + [1]) * 2


def test_missing_stream_codec_falls_back_to_full(tmp_path):
    engine = OnnxV3LiteEngine.__new__(OnnxV3LiteEngine)
    engine._lock = threading.RLock()
    engine._codec_dir = tmp_path
    engine._stream_checked = False
    engine.sess_codec_step = None
    engine.sess_codec_dec = Mock()
    engine.sess_codec_dec.run.return_value = [np.ones((1, 2, 10), dtype=np.float32)]
    assert len(engine._decode_codes(np.zeros((110, 16)))) == 10
    assert engine._stream_checked


def test_silence_uses_bounded_buffers():
    out = Mock()
    ws._write_silence(out, 1_000_001)
    lengths = [len(call.args[0]) for call in out.write.call_args_list]
    assert sum(lengths) == 1_000_001 and max(lengths) <= 65536


def test_denoiser_loads_once_and_only_when_requested():
    engine = OnnxV3LiteEngine.__new__(OnnxV3LiteEngine)
    engine._lock = threading.RLock()
    engine._denoiser_checked = False
    engine.use_speaker_embedding = False
    engine._load_denoiser = Mock(return_value=None)
    audio = np.zeros(4800, dtype=np.float32)
    engine.prepare_reference(audio, sr=48000, denoise=False, use_ref_codes=False)
    engine._load_denoiser.assert_not_called()
    engine.prepare_reference(audio, sr=48000, denoise=True, use_ref_codes=False)
    assert engine.denoiser is None
    engine._load_denoiser.assert_called_once()


@pytest.fixture
def podcast(tmp_path, monkeypatch):
    monkeypatch.setattr(history_store, "history_dir", lambda: tmp_path / "history")
    monkeypatch.setattr(ws.pronunciation_settings, "apply", lambda text: text)
    model = Mock()
    model.infer.side_effect = lambda text, **kw: np.full(800, int(text) / 10, np.float32)
    model.infer_batch.side_effect = lambda texts, **kw: [np.full(800, int(t) / 10, np.float32) for t in texts]
    monkeypatch.setattr(ws, "vieneu", model)
    monkeypatch.setattr(ws, "current_model_info", {"device": "cpu", "sample_rate": 8000})
    return TestClient(ws.app), model


@pytest.mark.parametrize("device", ["cpu", "cuda"])
def test_podcast_goes_directly_to_history_in_order(podcast, device):
    client, model = podcast
    ws.current_model_info["device"] = device
    script = "[A]: 1\n[B]: 2\n[A]: 3\n[B]: 4"
    response = client.post("/api/tts/conversation-to-history", json={
        "script": script, "speaker_mapping": {"A": "alice", "B": "bob"},
        "voice_name": "Podcast", "silence_duration": 0.1,
    })
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["turns_count"] == 4
    entry = body["entry"]
    assert entry["text"] == script and entry["mode"] == "conversation"
    assert entry["voice_name"] == "Podcast"
    wav, sr = sf.read(io.BytesIO(client.get(entry["audio_url"]).content))
    assert sr == 8000 and len(wav) == 7 * 800
    np.testing.assert_allclose(wav[::800], [0.1, 0, 0.2, 0, 0.3, 0, 0.4], atol=0.00004)
    if device == "cpu":
        model.infer_batch.assert_not_called()
        assert model.infer.call_count == 4
    else:
        model.infer.assert_not_called()
        assert [(c.kwargs["voice"], c.args[0]) for c in model.infer_batch.call_args_list] == [
            ("alice", ["1", "3"]), ("bob", ["2", "4"])]
    assert not list(history_store.history_dir().glob(".tmp-*"))


def test_podcast_error_leaves_no_history_or_temp_files(podcast):
    client, model = podcast
    model.infer.side_effect = [np.ones(800, np.float32), RuntimeError("error")]
    response = client.post("/api/tts/conversation-to-history", json={"script": "A: 1\nB: 2"})
    assert response.status_code == 500
    assert client.get("/api/history").json()["entries"] == []
    assert not list(history_store.history_dir().glob(".tmp-*"))


def test_podcast_mp3_and_cleanup(podcast, tmp_path, monkeypatch):
    client, _ = podcast
    path = tmp_path / "podcast.mp3"
    monkeypatch.setattr(ws, "_temp_audio_path", lambda *args: path)
    response = client.post("/api/tts/conversation", json={"script": "A: 1\nB: 2", "format": "mp3"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/mpeg"
    assert float(response.headers["x-duration-seconds"]) == pytest.approx(0.6)
    assert sf.info(io.BytesIO(response.content)).format == "MP3"
    assert not path.exists()


def test_gpu_dub_preserves_cpu_timeline(podcast, monkeypatch):
    client, model = podcast
    srt = "\n\n".join(
        f"{i}\n00:00:0{i},000 --> 00:00:0{i},500\n{i}" for i in (1, 2, 3)
    )

    def generate():
        response = client.post("/api/tts/dub-srt-to-history", json={"srt": srt})
        assert response.status_code == 200, response.text
        result = response.json()
        return result["srt"], client.get(result["entry"]["audio_url"]).content

    cpu = generate()
    model.infer_batch.assert_not_called()
    monkeypatch.setattr(ws, "UNIT_BATCH", 2)
    ws.current_model_info["device"] = "cuda"
    assert generate() == cpu
    assert [call.args[0] for call in model.infer_batch.call_args_list] == [["1", "2"], ["3"]]


@pytest.mark.parametrize("device", ["cpu", "cuda"])
def test_switching_model_mid_podcast_does_not_change_the_running_one(podcast, monkeypatch, device):
    """Đổi mô hình giữa bài: cả bài vẫn đọc bằng mô hình cũ, đúng tần số mẫu cũ."""
    client, old = podcast
    ws.current_model_info["device"] = device
    monkeypatch.setattr(ws, "UNIT_BATCH", 2)
    new = Mock()
    new.infer.side_effect = new.infer_batch.side_effect = AssertionError("đọc bằng mô hình mới")
    read, read_many = old.infer.side_effect, old.infer_batch.side_effect

    def switch():
        # Mô hình mới chỉ đọc tiếng Anh: các bước kiểm tra chữ cũng phải theo mô hình cũ.
        monkeypatch.setattr(ws, "vieneu", new)
        monkeypatch.setattr(ws, "current_model_info", {
            "device": "cpu", "sample_rate": 4000, "languages": [{"code": "en", "name": "English"}]})

    def infer(text, **kw):
        switch()
        return read("1")

    def infer_batch(texts, **kw):
        switch()
        return read_many(["1"] * len(texts))

    old.infer.side_effect, old.infer_batch.side_effect = infer, infer_batch
    response = client.post("/api/tts/conversation-to-history", json={
        "script": "\n".join(["A: được rồi"] * 4), "silence_duration": 0.1})
    assert response.status_code == 200, response.text
    assert response.json()["sample_rate"] == 8000
    assert response.json()["duration_seconds"] == pytest.approx(0.7)
    assert ws._model_info()["sample_rate"] == 4000   # bài sau dùng mô hình mới


def test_editable_entry_remembers_the_model_that_read_it(podcast, monkeypatch):
    client, old = podcast
    ws.current_model_info["name"] = "cũ"

    def infer(text, **kw):
        monkeypatch.setattr(ws, "current_model_info", {"name": "mới", "device": "cpu", "sample_rate": 4000})
        return np.ones(800, np.float32)

    old.infer.side_effect = infer
    response = client.post("/api/tts/generate-to-history", json={"text": "Một câu.", "editable": True})
    assert response.status_code == 200, response.text
    assert history_store.read_segments(response.json()["entry"]["id"])[1]["model"] == "cũ"


@pytest.mark.parametrize("url, body", [
    ("/api/tts/generate", {"text": "1"}),
    ("/api/tts/generate-with-subtitles", {"text": "1"}),
    ("/api/tts/generate-to-history", {"text": "1"}),
    ("/api/tts/conversation", {"script": "A: 1"}),
    ("/api/tts/conversation-to-history", {"script": "A: 1"}),
    ("/api/tts/dub-srt-to-history", {"srt": "1\n00:00:01,000 --> 00:00:02,000\n1"}),
])
def test_full_disk_is_refused_before_reading(podcast, monkeypatch, tmp_path, url, body):
    client, model = podcast
    monkeypatch.setattr(ws.tempfile, "tempdir", str(tmp_path))
    monkeypatch.setattr(history_store, "disk_free", lambda folder: 100 * 1024 ** 2)
    response = client.post(url, json=body)
    assert response.status_code == 507
    assert "còn trống 100 MB" in response.json()["detail"]
    model.infer.assert_not_called()
    assert not list(tmp_path.rglob("*.wav"))


def test_disk_check_scales_with_length_and_ignores_unknown(monkeypatch, tmp_path):
    monkeypatch.setattr(ws, "current_model_info", {"sample_rate": 48000})
    free = 500 * 1024 ** 2
    monkeypatch.setattr(history_store, "disk_free", lambda folder: free)
    ws._require_disk_space(tmp_path, 1800)          # 30 phút ~165 MB
    with pytest.raises(ws.HTTPException):
        ws._require_disk_space(tmp_path, 7200)      # 2 giờ ~660 MB
    monkeypatch.setattr(history_store, "disk_free", lambda folder: None)
    ws._require_disk_space(tmp_path, 7200)


def test_disk_free_of_folder_not_created_yet(tmp_path):
    assert history_store.disk_free(tmp_path / "a" / "b") > 0


def test_startup_removes_only_old_temp_files(tmp_path, monkeypatch):
    import os
    import time

    history, temp = tmp_path / "history", tmp_path / "temp"
    history.mkdir()
    temp.mkdir()
    monkeypatch.setattr(history_store, "history_dir", lambda: history)
    monkeypatch.setattr(ws.tempfile, "tempdir", str(temp))
    old = [history / ".tmp-old.wav", temp / "cit-tts-old.wav"]
    keep = [history / ".tmp-new.wav", history / "bai.wav", history / "index.json",
            temp / "cit-tts-new.wav", temp / "khac.wav"]
    for path in old + keep:
        path.write_bytes(b"x")
    for path in [*old, history / "bai.wav", history / "index.json", temp / "khac.wav"]:
        os.utime(path, (time.time() - 2 * 86400,) * 2)
    ws._remove_stale_temp()
    assert not any(path.exists() for path in old)
    assert all(path.exists() for path in keep)
