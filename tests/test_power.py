"""Đang tạo âm thanh thì app không bị Windows hạ tốc độ khi thu nhỏ."""
import asyncio
import sys
from types import SimpleNamespace

import numpy as np
import pytest

from apps import power, web_stream


@pytest.fixture
def switches(monkeypatch):
    calls = []
    monkeypatch.setattr(power, "_set_full_speed", calls.append)
    return calls


def test_restored_only_after_the_last_job(switches):
    with power.full_speed():
        with power.full_speed():
            assert switches == [True]
        assert switches == [True]
    assert switches == [True, False]


def test_restored_when_the_job_fails(switches):
    with pytest.raises(ValueError):
        with power.full_speed():
            raise ValueError
    assert switches == [True, False]


@pytest.fixture
def engine(monkeypatch, switches):
    during = []

    def read(text, **_):
        during.append(list(switches))
        return np.full(800, 0.1, dtype=np.float32)

    fake = SimpleNamespace(sample_rate=8000, infer=read,
                           infer_stream=lambda text, **kw: iter([read(text)]))
    monkeypatch.setattr(web_stream, "vieneu", fake)
    monkeypatch.setattr(web_stream, "current_model_info", {"name": "test", "sample_rate": 8000})
    return during


def test_reading_text_runs_at_full_speed(engine, switches):
    web_stream.generate_tts(web_stream.TtsGenerateReq(text="Xin chào."))
    assert engine == [[True]]
    assert switches == [True, False]


def test_stream_runs_at_full_speed_until_it_ends(engine, switches):
    response = asyncio.run(web_stream.stream("Xin chào."))
    assert switches == []  # chưa phát thì chưa bật

    async def drain():
        return [chunk async for chunk in response.body_iterator]

    assert asyncio.run(drain())
    assert engine == [[True]]
    assert switches == [True, False]


@pytest.mark.skipif(sys.platform != "win32", reason="chỉ dùng trên Windows")
def test_windows_accepts_the_setting():
    assert power._set_full_speed(True)
    assert power._set_full_speed(False)
