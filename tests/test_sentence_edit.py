"""Sửa từng câu trong "Bản đã tạo": bài dài sai một câu thì đọc lại riêng câu đó
rồi ghép vào file, không phải tạo lại cả bài."""
import io
from itertools import count
from unittest.mock import Mock

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from apps import history_store as hs
from apps import web_stream as ws

SR = 8000
TEXT = ("Câu thứ nhất khá dài để không bị gộp.\n"
        "Câu thứ hai cũng đủ dài nhé các bạn. Câu thứ ba là câu cuối cùng.")


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(hs, "history_dir", lambda: tmp_path / "history")
    monkeypatch.setattr(ws.pronunciation_settings, "apply", lambda t: t)
    lan = count(1)
    fake = Mock()
    # Mỗi lần đọc một mức biên độ khác nhau: nhận ra được đoạn nào là câu mới.
    fake.infer.side_effect = lambda seg, **kw: np.full(len(seg) * 100, next(lan) / 100, dtype=np.float32)
    monkeypatch.setattr(ws, "vieneu", fake)
    monkeypatch.setattr(ws, "model_status", {"state": "ok", "message": "Sẵn sàng"})
    monkeypatch.setattr(ws, "current_model_info", {"name": "VieNeu-TTS-v3-Turbo (int8)", "sample_rate": SR})
    return TestClient(ws.app), fake


def _tao(client, **extra):
    r = client.post("/api/tts/generate-to-history",
                    json={"text": TEXT, "voice_id": "Minh Đức", "voice_name": "Minh Đức", "editable": True, **extra})
    assert r.status_code == 200, r.text
    return r.json()["entry"]


def _audio(client, entry):
    return sf.read(io.BytesIO(client.get(entry["audio_url"]).content), dtype="int16")[0]


def test_tao_giong_ghi_vi_tri_tung_cau(api):
    client, _ = api
    entry = _tao(client)
    assert entry["editable"] is True
    body = client.get(f"/api/history/{entry['id']}/segments").json()
    assert body["same_model"] is True
    segs = body["segments"]
    assert [s["text"] for s in segs] == ["Câu thứ nhất khá dài để không bị gộp.",
                                        "Câu thứ hai cũng đủ dài nhé các bạn.",
                                        "Câu thứ ba là câu cuối cùng."]
    # Vị trí khớp audio thật: mỗi câu dài đúng len(chữ) * 100 mẫu.
    for s in segs:
        assert abs((s["end"] - s["start"]) * SR - len(s["text"]) * 100) <= SR / 1000
    assert segs[0]["start"] == 0 and segs[1]["start"] > segs[0]["end"]


@pytest.mark.parametrize("subtitles", [False, True])
def test_khong_sua_cau_gpu_chi_gop_lo_khi_co_phu_de(api, monkeypatch, subtitles):
    """Không lưu vị trí khi tắt sửa câu. GPU chỉ tách câu nếu cần mốc phụ đề."""
    client, fake = api
    monkeypatch.setattr(ws, "current_model_info", {**ws.current_model_info, "device": "cuda"})
    fake.infer_batch.side_effect = lambda texts, **kw: [np.full(800, 0.2, np.float32) for _ in texts]
    r = client.post("/api/tts/generate-to-history", json={"text": TEXT, "subtitles": subtitles})
    entry = r.json()["entry"]
    assert "editable" not in entry and entry.get("has_subtitles", False) is subtitles
    if subtitles:
        assert [c.args[0] for c in fake.infer_batch.call_args_list] == [TEXT.replace(". ", ".\n").split("\n")]
        fake.infer.assert_not_called()
    else:
        fake.infer_batch.assert_not_called()
        assert [c.args[0] for c in fake.infer.call_args_list] == [TEXT]
    assert client.get(f"/api/history/{entry['id']}/segments").status_code == 409
    assert not list(hs.history_dir().glob("*.segments.json"))


def test_doc_lai_mot_cau_roi_giu_chi_doi_dung_cau_do(api, tmp_path):
    client, fake = api
    entry = _tao(client, subtitles=True)
    truoc = _audio(client, entry)
    segs = client.get(f"/api/history/{entry['id']}/segments").json()["segments"]

    moi = "Câu thứ hai đã được sửa lại cho dài hơn hẳn trước đây."
    p = client.post(f"/api/history/{entry['id']}/segments/1/preview", json={"text": moi})
    assert p.status_code == 200, p.text
    prev = p.json()
    assert prev["text"] == moi and prev["duration"] == len(moi) * 100 / SR
    # Đọc lại không cố định seed, đúng giọng của bài.
    assert fake.infer.call_args.kwargs["voice"] == "Minh Đức"
    assert client.get(prev["audio_url"]).headers["content-type"] == "audio/wav"
    # Nghe thử chưa đụng vào bài.
    assert np.array_equal(_audio(client, entry), truoc)

    r = client.post(f"/api/history/{entry['id']}/segments/1/apply",
                    json={"preview_id": prev["preview_id"], "text": moi})
    assert r.status_code == 200, r.text
    sau = _audio(client, entry)
    s1, e1 = round(segs[1]["start"] * SR), round(segs[1]["end"] * SR)
    delta = len(moi) * 100 - (e1 - s1)
    assert len(sau) == len(truoc) + delta
    assert np.array_equal(sau[:s1], truoc[:s1])                    # trước câu: y nguyên
    assert np.array_equal(sau[s1 + e1 - s1 + delta:], truoc[e1:])  # sau câu: y nguyên
    assert len(set(sau[s1:s1 + len(moi) * 100].tolist())) == 1     # câu mới: một lần đọc
    assert sau[s1] != truoc[s1]

    out = client.get(f"/api/history/{entry['id']}/segments").json()["segments"]
    assert out[1]["text"] == moi
    assert round(out[2]["start"] * SR) == round(segs[2]["start"] * SR) + delta
    listed = client.get("/api/history").json()["entries"][0]
    assert listed["text"] == TEXT.replace("Câu thứ hai cũng đủ dài nhé các bạn.", moi)
    assert abs(listed["duration_seconds"] - len(sau) / SR) < 1e-6
    srt = client.get(entry["subtitles_url"]).text
    assert "đã được sửa lại" in srt and "cũng đủ dài" not in srt
    # Dùng xong thì bỏ file nghe thử; chỉ còn câu cũ cất lại để hoàn tác.
    assert client.get(prev["audio_url"]).status_code == 404
    assert len(list((tmp_path / "history").glob(".tmp-*"))) == 1


def _thay(client, entry, i, chu):
    p = client.post(f"/api/history/{entry['id']}/segments/{i}/preview", json={"text": chu}).json()
    r = client.post(f"/api/history/{entry['id']}/segments/{i}/apply", json={"preview_id": p["preview_id"], "text": chu})
    assert r.status_code == 200, r.text


def test_hoan_tac_tra_lai_y_nguyen_tung_buoc(api, tmp_path):
    client, _ = api
    entry = _tao(client, subtitles=True)
    url = f"/api/history/{entry['id']}/segments"

    def chup():
        body = client.get(url).json()["segments"]
        return (_audio(client, entry).tolist(), [(s["text"], s["start"], s["end"]) for s in body],
                client.get("/api/history").json()["entries"][0]["text"], client.get(entry["subtitles_url"]).text)

    goc = chup()
    assert not any(s["can_undo"] for s in client.get(url).json()["segments"])
    _thay(client, entry, 1, "Câu thứ hai sửa lần một, dài hơn hẳn trước đây.")
    lan1 = chup()
    _thay(client, entry, 0, "Câu đầu cũng sửa lại.")   # câu khác dời chỗ câu 1
    _thay(client, entry, 1, "Câu hai lần hai.")
    assert [s["can_undo"] for s in client.get(url).json()["segments"]] == [True, True, False]
    assert client.post(f"{url}/1/undo").status_code == 200
    assert client.post(f"{url}/0/undo").status_code == 200
    assert chup() == lan1
    assert client.post(f"{url}/1/undo").status_code == 200
    assert chup() == goc
    assert client.post(f"{url}/1/undo").status_code == 409
    assert client.post(f"{url}/9/undo").status_code == 404
    assert not list((tmp_path / "history").glob(".tmp-*"))


def test_het_ban_cu_thi_khong_hoan_tac_va_xoa_muc_xoa_ca_ban_cu(api, tmp_path):
    client, _ = api
    entry = _tao(client)
    _thay(client, entry, 0, "Câu đầu sửa lại.")
    _thay(client, entry, 2, "Câu cuối sửa lại.")
    url = f"/api/history/{entry['id']}/segments"
    cu = hs.read_segments(entry["id"])[1]["segments"][0]["undo"][-1]["id"]
    hs.preview_path(cu).unlink()
    assert client.get(url).json()["segments"][0]["can_undo"] is False
    assert client.post(f"{url}/0/undo").status_code == 409
    client.delete(f"/api/history/{entry['id']}")
    assert not list((tmp_path / "history").glob("*.wav")) and not list((tmp_path / "history").glob(".tmp-*"))


def test_doc_lai_giu_chu_cu_khi_khong_sua(api):
    client, _ = api
    entry = _tao(client)
    p = client.post(f"/api/history/{entry['id']}/segments/0/preview", json={}).json()
    assert p["text"] == "Câu thứ nhất khá dài để không bị gộp."
    r = client.post(f"/api/history/{entry['id']}/segments/0/apply", json={"preview_id": p["preview_id"], "text": p["text"]})
    assert r.json()["entry"]["text"] == TEXT


def test_khac_mo_hinh_thi_khong_cho_doc_lai(api, monkeypatch):
    client, _ = api
    entry = _tao(client)
    monkeypatch.setattr(ws, "current_model_info", {"name": "Kokoro-82M (Multilingual)", "sample_rate": SR})
    assert client.get(f"/api/history/{entry['id']}/segments").json()["same_model"] is False
    r = client.post(f"/api/history/{entry['id']}/segments/0/preview", json={})
    assert r.status_code == 409 and "VieNeu-TTS-v3-Turbo (int8)" in r.json()["detail"]


def test_mo_hinh_doc_lan_nao_cung_nhu_nhau_thi_bao_khong_doc_lai_duoc(api, monkeypatch):
    client, _ = api
    entry = _tao(client)
    url = f"/api/history/{entry['id']}/segments"
    assert client.get(url).json()["can_vary"] is True
    monkeypatch.setattr(ws, "current_model_info", {**ws.current_model_info, "supports_seed": False})
    assert client.get(url).json()["can_vary"] is False


def test_ban_cu_khong_sua_tung_cau_duoc(api):
    client, _ = api
    old = client.post("/api/history", data={"text": "Xin chào", "format": "wav"},
                      files={"audio": ("a.wav", b"RIFFdata")}).json()
    assert "editable" not in old
    assert client.get(f"/api/history/{old['id']}/segments").status_code == 409


@pytest.mark.parametrize("text", ["Câu một. [nghỉ 2s] Câu hai.", "   "])
def test_chu_sua_khong_hop_le(api, text):
    client, _ = api
    entry = _tao(client)
    r = client.post(f"/api/history/{entry['id']}/segments/0/preview", json={"text": text})
    assert r.status_code == 400


def test_cau_hoac_ban_nghe_thu_khong_ton_tai(api):
    client, _ = api
    entry = _tao(client)
    assert client.post(f"/api/history/{entry['id']}/segments/9/preview", json={}).status_code == 404
    r = client.post(f"/api/history/{entry['id']}/segments/0/apply", json={"preview_id": "../x", "text": "a"})
    assert r.status_code == 404
    assert client.get("/api/history/previews/" + "0" * 32).status_code == 404


def test_xoa_muc_xoa_ca_file_vi_tri_cau(api, tmp_path):
    client, _ = api
    entry = _tao(client)
    assert list((tmp_path / "history").glob("*.segments.json"))
    client.delete(f"/api/history/{entry['id']}")
    assert not list((tmp_path / "history").glob("*.segments.json"))


def test_thay_chu_dung_lan_xuat_hien(api):
    segs = [{"text": "A lặp."}, {"text": "B."}, {"text": "A lặp."}]
    assert hs._replace_text("A lặp. B.\nA lặp.", segs, 2, "C.") == "A lặp. B.\nC."
    assert hs._replace_text("khác hẳn", segs, 0, "C.") == "khác hẳn"


def test_gpu_doc_theo_lo_van_ghi_vi_tri_tung_cau(api, monkeypatch):
    client, fake = api
    monkeypatch.setattr(ws, "current_model_info",
                        {"name": "VieNeu-TTS-v3-Turbo (GPU)", "sample_rate": SR, "device": "cuda"})
    monkeypatch.setattr(ws, "UNIT_BATCH", 2)
    fake.infer_batch.side_effect = lambda texts, **kw: [np.full(len(x) * 100, 0.2, dtype=np.float32) for x in texts]
    fake.infer.reset_mock()
    entry = _tao(client)
    # 3 câu, lô 2 câu: hai lần gọi, không đọc lẻ câu nào.
    assert [len(c.args[0]) for c in fake.infer_batch.call_args_list] == [2, 1]
    assert fake.infer.call_count == 0
    segs = client.get(f"/api/history/{entry['id']}/segments").json()["segments"]
    assert len(segs) == 3
    for s in segs:
        assert abs((s["end"] - s["start"]) * SR - len(s["text"]) * 100) <= SR / 1000


def test_gpu_co_dinh_seed_van_doc_theo_lo_va_lap_lai_duoc(api, monkeypatch):
    client, fake = api
    monkeypatch.setattr(ws, "current_model_info",
                        {"name": "VieNeu-TTS-v3-Turbo (GPU)", "sample_rate": SR, "device": "cuda"})
    monkeypatch.setattr(ws, "UNIT_BATCH", 2)
    fake.infer_batch.side_effect = lambda texts, **kw: [
        np.full(len(t) * 100, np.random.random() / 2 + 0.1, dtype=np.float32) for t in texts]
    lan1, lan2 = _audio(client, _tao(client, seed=1234)), _audio(client, _tao(client, seed=1234))
    assert fake.infer_batch.call_count == 4 and fake.infer.call_count == 0
    assert np.array_equal(lan1, lan2)


def test_cpu_thi_doc_tung_cau(api, monkeypatch):
    client, fake = api
    monkeypatch.setattr(ws, "current_model_info", {"name": "VieNeu-TTS-v3-Turbo (int8)", "sample_rate": SR, "device": "cpu"})
    _tao(client)
    assert fake.infer_batch.call_count == 0


@pytest.fixture
def may_chu_that(api):
    """Server thật trên cổng trống: TestClient nhận hết file một lượt nên không tái
    hiện được trình duyệt đang tải dở."""
    import threading
    import time

    import uvicorn

    server = uvicorn.Server(uvicorn.Config(ws.app, host="127.0.0.1", port=0, log_level="error", ws="none", lifespan="off"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(200):
        if server.started:
            break
        time.sleep(0.05)
    yield server.servers[0].sockets[0].getsockname()[1]
    server.should_exit = True
    server.force_exit = True
    thread.join(10)


def _bai_dai(client, entry, giay=3000):
    """Kéo dài file của mục cho vượt bộ đệm mạng (bài thật ~1 tiếng)."""
    path = hs._audio_path(entry["id"])[1]
    data = sf.read(str(path), dtype="int16")[0]
    sf.write(str(path), np.concatenate([data, np.zeros(SR * giay, dtype=np.int16)]), SR, subtype="PCM_16")
    return path


def _mo_phat_do(port, entry):
    """Như trình duyệt: nhận phần đầu rồi thôi đọc, vẫn giữ kết nối."""
    import socket

    s = socket.create_connection(("127.0.0.1", port))
    s.sendall(f"GET {entry['audio_url']} HTTP/1.1\r\nHost: 127.0.0.1\r\nRange: bytes=0-\r\n\r\n".encode())
    assert b"206" in s.recv(1024)
    return s


def test_giu_cau_khi_trinh_duyet_dang_phat_bai_dai(api, may_chu_that):
    client, _ = api
    entry = _tao(client)
    path = _bai_dai(client, entry)
    truoc = sf.info(str(path)).frames
    prev = client.post(f"/api/history/{entry['id']}/segments/1/preview", json={}).json()
    with _mo_phat_do(may_chu_that, entry):
        assert str(path) in hs._sending
        r = client.post(f"/api/history/{entry['id']}/segments/1/apply",
                        json={"preview_id": prev["preview_id"], "text": prev["text"]})
        assert r.status_code == 200, r.text
    assert sf.info(str(path)).frames == truoc   # cùng chữ: cùng độ dài
    assert len(list(path.parent.glob(hs._TEMP_PREFIX + "*"))) == 1   # câu cũ, để hoàn tác


def test_xoa_muc_dang_phat_khong_de_lai_file(api, may_chu_that):
    client, _ = api
    entry = _tao(client)
    path = _bai_dai(client, entry)
    with _mo_phat_do(may_chu_that, entry):
        assert client.delete(f"/api/history/{entry['id']}").status_code == 200
        assert not path.exists()


def test_chuong_trinh_khac_giu_file_thi_bao_ro(api, monkeypatch):
    client, _ = api
    entry = _tao(client)
    prev = client.post(f"/api/history/{entry['id']}/segments/1/preview", json={}).json()
    truoc = _audio(client, entry)

    def bi_khoa(path, action, timeout):
        raise PermissionError(13, "đang mở")

    monkeypatch.setattr(hs, "_when_released", bi_khoa)
    r = client.post(f"/api/history/{entry['id']}/segments/1/apply",
                    json={"preview_id": prev["preview_id"], "text": prev["text"]})
    assert r.status_code == 409 and "chương trình khác" in r.json()["detail"]
    assert np.array_equal(_audio(client, entry), truoc)
    assert client.get(prev["audio_url"]).status_code == 200   # vẫn bấm lại được


def test_luu_toc_do_va_mo_hinh_de_uoc_tinh_thoi_luong(api):
    client, _ = api
    entry = _tao(client, speed=1.25, editable=False)
    saved = client.get("/api/history").json()["entries"][0]
    for e in (entry, saved):
        assert (e["speed"], e["model"]) == (1.25, client.get("/health").json()["engine"])
