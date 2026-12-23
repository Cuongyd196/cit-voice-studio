"""Mô hình đã tải đủ thì nạp không ra mạng; lúc tải thì vẫn ra mạng được."""
import sys
import types

import pytest
from huggingface_hub import constants, get_session
from huggingface_hub.errors import OfflineModeIsEnabled

from apps import hf_network, model_catalog as mc, web_stream


@pytest.fixture(autouse=True)
def _reset(monkeypatch):
    monkeypatch.delenv("HF_HUB_OFFLINE", raising=False)
    hf_network.set_offline(False)
    yield
    hf_network.set_offline(False)


def test_tat_mang_ca_hub_lan_transformers(monkeypatch):
    fake = types.ModuleType("transformers.utils.hub")
    fake._is_offline_mode = False
    monkeypatch.setitem(sys.modules, "transformers.utils.hub", fake)
    get_session()  # session tạo trước khi tắt mạng cũng phải bị chặn
    hf_network.set_offline(True)
    assert constants.HF_HUB_OFFLINE and fake._is_offline_mode
    with pytest.raises(OfflineModeIsEnabled):
        get_session().get("https://huggingface.co")
    with hf_network.online():
        with hf_network.online():
            pass
        assert not constants.HF_HUB_OFFLINE and not fake._is_offline_mode
    assert constants.HF_HUB_OFFLINE


@pytest.mark.parametrize("downloaded", [True, False])
def test_nap_mo_hinh_theo_dung_trang_thai_da_tai(monkeypatch, downloaded):
    seen = []
    monkeypatch.setattr(mc, "is_downloaded", lambda _s: downloaded)
    monkeypatch.setattr(web_stream, "_load_model_instance", lambda *_a: seen.append(constants.HF_HUB_OFFLINE))
    web_stream.load_model_instance("VieNeu-TTS-v3-Turbo (GPU)")
    assert seen == [downloaded]


def test_thieu_file_thi_thu_lai_qua_mang(monkeypatch):
    seen = []

    def load(*_a):
        seen.append(constants.HF_HUB_OFFLINE)
        if constants.HF_HUB_OFFLINE:
            raise OSError("thiếu model.safetensors")

    monkeypatch.setattr(mc, "is_downloaded", lambda _s: True)
    monkeypatch.setattr(web_stream, "_load_model_instance", load)
    web_stream.load_model_instance("VieNeu-TTS-v3-Turbo (GPU)")
    assert seen == [True, False]


def test_loi_khac_khong_thu_lai(monkeypatch):
    calls = []

    def load(*_a):
        calls.append(1)
        raise RuntimeError("hết VRAM")

    monkeypatch.setattr(mc, "is_downloaded", lambda _s: True)
    monkeypatch.setattr(web_stream, "_load_model_instance", load)
    with pytest.raises(RuntimeError):
        web_stream.load_model_instance("VieNeu-TTS-v3-Turbo (GPU)")
    assert calls == [1]
