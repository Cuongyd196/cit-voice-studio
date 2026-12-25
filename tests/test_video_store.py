"""Menu "Tạo Video": dự án lưu trên ổ đĩa, giọng từng cảnh và ghi MP4 từng phần."""
import io
import json
import os
import time
from collections import namedtuple
from unittest.mock import Mock

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from apps import video_store as vs
from apps import web_stream as ws

SR = 8000
PNG = b"\x89PNG\r\n\x1a\n" + b"x" * 20
SCENE = {"id": "a", "title": "Sự bay hơi", "script": "Ánh nắng làm ấm mặt hồ."}
BODY = {"name": "Vòng tuần hoàn của nước", "portrait": True, "captions": True, "scenes": [SCENE]}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(vs, "video_dir", lambda: tmp_path / "tao-video")
    monkeypatch.setattr(ws.pronunciation_settings, "apply", lambda t: t)
    fake = Mock()
    fake.infer.side_effect = lambda seg, **kw: np.full(len(seg) * 100, 0.2, dtype=np.float32)
    monkeypatch.setattr(ws, "vieneu", fake)
    monkeypatch.setattr(ws, "model_status", {"state": "ok", "message": "Sẵn sàng"})
    monkeypatch.setattr(ws, "current_model_info", {"name": "VieNeu-TTS-v3-Turbo (int8)", "sample_rate": SR})
    return TestClient(ws.app, base_url="http://127.0.0.1")


def create(client, **extra):
    r = client.post("/api/video/projects", json={**BODY, **extra})
    assert r.status_code == 200, r.text
    return r.json()


def test_du_an_con_nguyen_khi_mo_lai(client):
    p = create(client)
    got = client.get(f"/api/video/projects/{p['id']}").json()
    assert got["name"] == BODY["name"] and got["scenes"] == [SCENE] and got["portrait"] is True
    summary = client.get("/api/video/projects").json()["projects"]
    assert [(s["id"], s["scene_count"]) for s in summary] == [(p["id"], 1)]


def test_sua_doi_ten_xoa(client, tmp_path):
    a, b = create(client, name="A"), create(client, name="B")
    time.sleep(0.01)
    assert client.put(f"/api/video/projects/{a['id']}", json={**BODY, "name": "A mới"}).status_code == 200
    assert [s["name"] for s in client.get("/api/video/projects").json()["projects"]] == ["A mới", "B"]
    assert client.delete(f"/api/video/projects/{a['id']}").status_code == 200
    assert not (tmp_path / "tao-video" / a["id"]).exists()
    # Lần tự lưu đến muộn không được làm dự án đã xoá sống lại.
    assert client.put(f"/api/video/projects/{a['id']}", json=BODY).status_code == 404
    assert [s["id"] for s in client.get("/api/video/projects").json()["projects"]] == [b["id"]]


def test_du_an_hong_khong_chan_du_an_khac(client, tmp_path):
    good, bad = create(client), create(client)
    (tmp_path / "tao-video" / bad["id"] / "project.json").write_text("{hỏng", encoding="utf-8")
    assert [s["id"] for s in client.get("/api/video/projects").json()["projects"]] == [good["id"]]
    assert client.get(f"/api/video/projects/{bad['id']}").status_code == 409


def test_anh_nhan_theo_noi_dung_khong_theo_ten(client):
    p = create(client)
    url = f"/api/video/projects/{p['id']}/images"
    r = client.post(url, files={"image": ("trang1.txt", PNG)})
    assert r.status_code == 200
    got = client.get(f"/api/video/projects/{p['id']}/files/{r.json()['file']}")
    assert got.content == PNG and got.headers["content-type"] == "image/png"
    assert client.post(url, files={"image": ("a.png", b"<svg onload=x>")}).status_code == 415


@pytest.mark.parametrize("name", ["project.json", "..%2Fproject.json", "a.png", "x" * 32 + ".png"])
def test_khong_doc_file_ngoai_du_an(client, name):
    p = create(client)
    assert client.get(f"/api/video/projects/{p['id']}/files/{name}").status_code == 404
    assert client.get("/api/video/projects/..%2F..").status_code == 404


def test_trang_web_la_khong_goi_duoc(client):
    r = client.get("/api/video/projects", headers={"Origin": "https://example.com"})
    assert r.status_code == 403


def test_giong_canh_co_moc_phu_de(client, tmp_path):
    p = create(client)
    r = client.post(f"/api/video/projects/{p['id']}/voice",
                    json={"text": "Ánh nắng làm ấm mặt hồ nước. Nước dần chuyển thành hơi nước.", "voice_id": "Minh Đức"})
    assert r.status_code == 200, r.text
    voice = r.json()
    data, sr = sf.read(io.BytesIO(client.get(f"/api/video/projects/{p['id']}/files/{voice['file']}").content))
    assert sr == SR and abs(len(data) / sr - voice["duration"]) < 1e-6
    assert [c["text"] for c in voice["cues"]] == ["Ánh nắng làm ấm mặt hồ nước.", "Nước dần chuyển thành hơi nước."]
    assert voice["cues"][0]["end"] <= voice["cues"][1]["start"] <= voice["duration"]


def test_giong_loi_khong_de_lai_file(client, tmp_path):
    p = create(client)
    ws.vieneu.infer.side_effect = RuntimeError("hỏng")
    assert client.post(f"/api/video/projects/{p['id']}/voice", json={"text": "Xin chào các em."}).status_code == 500
    assert list((tmp_path / "tao-video" / p["id"] / "files").iterdir()) == []
    assert client.post(f"/api/video/projects/{p['id']}/voice", json={"text": "  "}).status_code == 400


def test_mo_du_an_don_file_thua_giu_file_dang_dung(client, tmp_path):
    p = create(client)
    names = [client.post(f"/api/video/projects/{p['id']}/images", files={"image": ("a.png", PNG)}).json()["file"]
             for _ in range(3)]
    files = tmp_path / "tao-video" / p["id"] / "files"
    old = time.time() - 7200
    for name in names[:2]:
        os.utime(files / name, (old, old))
    client.put(f"/api/video/projects/{p['id']}", json={**BODY, "scenes": [{**SCENE, "image": names[0]}]})
    client.get(f"/api/video/projects/{p['id']}")
    # [0] đang dùng, [1] thừa và cũ, [2] thừa nhưng vừa thêm (giao diện có thể chưa lưu).
    assert sorted(f.name for f in files.iterdir()) == sorted([names[0], names[2]])


def test_ghi_mp4_tung_phan_khong_theo_thu_tu(client):
    export = client.post("/api/video/exports", json={"expected_bytes": 10}).json()["id"]
    url = f"/api/video/exports/{export}"
    assert client.put(f"{url}?position=4", content=b"WXYZ").status_code == 200
    assert client.put(f"{url}?position=0", content=b"abcd").status_code == 200
    got = client.get(url)
    assert got.content == b"abcdWXYZ" and got.headers["content-type"] == "video/mp4"
    named = client.get(url, params={"filename": "Bài giảng 1.mp4"}).headers["content-disposition"]
    assert "B%C3%A0i%20gi%E1%BA%A3ng%201.mp4" in named
    assert client.put(f"{url}?position=-1", content=b"x").status_code == 400
    assert client.delete(url).status_code == 200
    assert client.get(url).status_code == 404


def test_o_dia_day_bao_ngay_truoc_khi_xuat(client, monkeypatch):
    usage = namedtuple("usage", "total used free")
    monkeypatch.setattr(vs.history_store.shutil, "disk_usage", lambda d: usage(10 ** 12, 0, 300 * 1024 ** 2))
    assert client.post("/api/video/exports", json={"expected_bytes": 50 * 1024 ** 2}).status_code == 200
    r = client.post("/api/video/exports", json={"expected_bytes": 500 * 1024 ** 2})
    assert r.status_code == 507 and "không đủ để xuất video" in r.json()["detail"]


def test_luu_video_ra_thu_muc_nguoi_dung(client, tmp_path, monkeypatch):
    from apps.desktop_app import DesktopApi

    api = DesktopApi()
    api.set_window(Mock())
    monkeypatch.setattr(api, "_after_save", lambda path: {"success": True, "path": path})
    export = client.post("/api/video/exports", json={"expected_bytes": 1}).json()["id"]
    client.put(f"/api/video/exports/{export}?position=0", content=b"mp4")
    monkeypatch.setattr(api, "_ask_save_path", lambda name: None)
    assert api.save_video_export(export, "a.mp4") == {"success": False, "cancelled": True}
    target = tmp_path / "Bài giảng.mp4"
    monkeypatch.setattr(api, "_ask_save_path", lambda name: str(target))
    assert api.save_video_export(export, "a.mp4")["success"] and target.read_bytes() == b"mp4"
    assert api.save_video_export(export, "a.mp4")["success"] is False  # đã chuyển đi


def test_cau_bao_loi_deu_co_ban_tieng_anh():
    import re
    from pathlib import Path

    root = Path(vs.__file__).resolve().parents[1]
    english = json.loads((root / "app-desktop/cit-voice-app/src/i18n/en-server.json").read_text(encoding="utf-8"))
    details = re.findall(r'detail="([^"]+)"\)', Path(vs.__file__).read_text(encoding="utf-8"))
    assert details and [d for d in details if d not in english] == []
