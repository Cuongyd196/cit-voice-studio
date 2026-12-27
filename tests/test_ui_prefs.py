"""Tuỳ chọn giao diện lưu xuống đĩa: app desktop (PyWebView private_mode) xoá
localStorage mỗi lần tắt, người dùng chọn giao diện tối xong mở lại thấy sáng."""
import pytest
from fastapi.testclient import TestClient

from apps import ui_prefs


@pytest.fixture(autouse=True)
def _tep_tam(tmp_path, monkeypatch):
    monkeypatch.setattr(ui_prefs, "settings_path", lambda: tmp_path / "cfg" / "ui-prefs.json")


@pytest.fixture
def client():
    import apps.web_stream as ws

    return TestClient(ws.app, base_url="http://127.0.0.1:8001")


def test_chua_co_file_thi_rong():
    assert ui_prefs.load() == {}


def test_luu_roi_doc_lai_va_gop_tung_phan():
    ui_prefs.update({"theme": "dark"})
    ui_prefs.update({"playbackSpeed": 1.25, "autoPlayOnGenerate": False})
    assert ui_prefs.load() == {"theme": "dark", "playbackSpeed": 1.25, "autoPlayOnGenerate": False}


def test_bo_khoa_la_va_gia_tri_sai_kieu():
    out = ui_prefs.update({
        "theme": "tim", "apiUrl": "http://x", "playbackSpeed": True,
        "silenceDuration": 99, "autoPlayOnGenerate": "có",
    })
    assert out == {}


def test_tu_phat_cau_tiep_theo_luu_duoc():
    ui_prefs.update({"sentenceAutoNext": False})
    assert ui_prefs.load() == {"sentenceAutoNext": False}
    assert ui_prefs.update({"sentenceAutoNext": "tắt"}) == {"sentenceAutoNext": False}


def test_giong_mo_san_luu_va_bo_chon_duoc():
    ui_prefs.update({"defaultVoiceId": "Trúc Ly"})
    assert ui_prefs.load() == {"defaultVoiceId": "Trúc Ly"}
    ui_prefs.update({"defaultVoiceId": ""})
    assert ui_prefs.load() == {"defaultVoiceId": ""}


@pytest.mark.parametrize("sai", ["x" * 201, 5, None, ["Trúc Ly"]])
def test_bo_ma_giong_khong_hop_le(sai):
    assert ui_prefs.update({"defaultVoiceId": sai}) == {}


def test_giong_yeu_thich_luu_va_bo_het_duoc():
    ui_prefs.update({"favoriteVoiceIds": ["Trúc Ly", "af_heart"]})
    ui_prefs.update({"theme": "dark"})
    assert ui_prefs.load() == {"favoriteVoiceIds": ["Trúc Ly", "af_heart"], "theme": "dark"}
    ui_prefs.update({"favoriteVoiceIds": []})
    assert ui_prefs.load()["favoriteVoiceIds"] == []


@pytest.mark.parametrize("sai", ["Trúc Ly", [1], [""], ["x" * 201], ["a"] * 501, None])
def test_giong_yeu_thich_sai_thi_giu_danh_sach_cu(sai):
    ui_prefs.update({"favoriteVoiceIds": ["Trúc Ly"]})
    assert ui_prefs.update({"favoriteVoiceIds": sai}) == {"favoriteVoiceIds": ["Trúc Ly"]}


def test_luu_cung_luc_khong_mat_thay_doi():
    from concurrent.futures import ThreadPoolExecutor

    changes = [{"theme": "dark"}, {"withSubtitles": True}, {"stableVoice": True},
               {"favoriteVoiceIds": ["Trúc Ly"]}, {"playbackSpeed": 1.25}]
    for _ in range(5):
        ui_prefs.settings_path().unlink(missing_ok=True)
        with ThreadPoolExecutor(5) as pool:
            list(pool.map(ui_prefs.update, changes))
        assert len(ui_prefs.load()) == 5


def test_file_hong_thi_rong():
    p = ui_prefs.settings_path()
    p.parent.mkdir(parents=True)
    p.write_text("không phải json", encoding="utf-8")
    assert ui_prefs.load() == {}
    p.write_text("[1, 2]", encoding="utf-8")
    assert ui_prefs.load() == {}


def test_api_get_put(client):
    assert client.get("/api/ui/prefs").json() == {}
    r = client.put("/api/ui/prefs", json={"theme": "dark"})
    assert r.status_code == 200 and r.json() == {"theme": "dark"}
    assert client.get("/api/ui/prefs").json() == {"theme": "dark"}


def test_trang_web_la_khong_doi_duoc(client):
    r = client.put("/api/ui/prefs", json={"theme": "dark"},
                   headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert ui_prefs.load() == {}


# ---- Ngôn ngữ giao diện ----

@pytest.fixture
def chua_dung_app(tmp_path, monkeypatch):
    from apps import terms

    monkeypatch.setattr(terms, "terms_path", lambda: tmp_path / "terms-accepted.json")
    return terms.terms_path()


def test_cai_moi_thi_de_giao_dien_tu_nhan(chua_dung_app):
    assert ui_prefs.ui_language() == ""


def test_nguoi_dung_cu_giu_tieng_viet(chua_dung_app):
    chua_dung_app.write_text("{}", encoding="utf-8")
    assert ui_prefs.ui_language() == "vi"


def test_co_tuy_chon_cu_thi_giu_tieng_viet(chua_dung_app):
    ui_prefs.update({"theme": "dark"})
    assert ui_prefs.ui_language() == "vi"


def test_ngon_ngu_da_chon_duoc_uu_tien(chua_dung_app):
    chua_dung_app.write_text("{}", encoding="utf-8")
    ui_prefs.update({"language": "en"})
    assert ui_prefs.ui_language() == "en"
    assert ui_prefs.update({"language": "\"><script>"})["language"] == "en"


def test_trang_chu_gan_ngon_ngu(client, chua_dung_app, tmp_path, monkeypatch):
    import apps.web_stream as ws

    (tmp_path / "index.html").write_text('<!doctype html>\n<html lang="vi"></html>', encoding="utf-8")
    monkeypatch.setattr(ws, "DIST_DIR", tmp_path)
    ui_prefs.update({"language": "en"})
    assert '<html data-ui-lang="en" lang="vi">' in client.get("/").text


@pytest.mark.parametrize(("ghi", "mong"), [("en", "en"), ("vi\r\n", "vi"), ("xx", ""), ("", "")])
def test_ngon_ngu_chon_trong_bo_cai(chua_dung_app, tmp_path, monkeypatch, ghi, mong):
    from apps import runtime_paths

    monkeypatch.setattr(runtime_paths, "app_root", lambda: tmp_path)
    (tmp_path / "setup-language.txt").write_text(ghi, encoding="utf-8")
    assert ui_prefs.ui_language() == mong
    ui_prefs.update({"language": "vi"})  # đổi trong app thì app thắng
    assert ui_prefs.ui_language() == "vi"


def test_goi_y_giong_nuoc_ngoai_khop_danh_muc():
    """ForeignVoicesHint.tsx ghi thẳng mã mô hình: đổi mã ở danh mục thì phải đổi theo."""
    import re
    from pathlib import Path

    from apps import model_catalog

    source = (Path(__file__).resolve().parents[1] / "app-desktop/cit-voice-app/src/features/tts/components"
              / "ForeignVoicesHint.tsx").read_text(encoding="utf-8")
    prefixes = re.findall(r'prefix: "([^"]+)"', source)
    first = [next(m.id for m in model_catalog.MODELS if m.id.startswith(p)) for p in prefixes]
    assert first == [model_catalog.KOKORO_ID, model_catalog.SUPERTONIC_ID]
    assert ui_prefs.update({"foreignVoicesHintDismissed": True})["foreignVoicesHintDismissed"] is True


def test_nho_cac_cong_tac_tao_giong():
    bat = {"withSubtitles": True, "allowSentenceEdit": True, "stableVoice": True}
    ui_prefs.update(bat)
    assert ui_prefs.load() == bat
    ui_prefs.update({"allowSentenceEdit": False, "stableVoice": "true"})  # sai kiểu thì bỏ qua
    assert ui_prefs.load() == {**bat, "allowSentenceEdit": False}
