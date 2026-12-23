"""Chế độ ngoại tuyến phải chạy với cả huggingface_hub 0.x và 1.x (bản macOS dùng 1.x)."""
import pytest
from huggingface_hub import constants, utils

from apps import hf_network


@pytest.fixture(autouse=True)
def _restore(monkeypatch):
    monkeypatch.delenv("HF_HUB_OFFLINE", raising=False)
    yield
    hf_network.set_offline(False)


def test_bat_tat_ngoai_tuyen():
    hf_network.set_offline(True)
    assert constants.HF_HUB_OFFLINE is True
    with hf_network.online():
        assert constants.HF_HUB_OFFLINE is False
    assert constants.HF_HUB_OFFLINE is True


def test_huggingface_hub_1x_khong_co_reset_sessions(monkeypatch):
    monkeypatch.delattr(utils, "reset_sessions", raising=False)
    hf_network.set_offline(True)
    assert constants.HF_HUB_OFFLINE is True


def test_ngoai_tuyen_thi_khong_gui_yeu_cau():
    # Tạo session trước khi bật cờ: đúng tình huống app đã ra mạng rồi mới nạp mô hình.
    utils.get_session()
    hf_network.set_offline(True)
    with pytest.raises(Exception, match="offline mode"):
        utils.get_session().get("http://127.0.0.1:9/khong-duoc-goi")
