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
