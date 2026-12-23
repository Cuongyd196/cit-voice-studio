"""Tải tiếp file lớn, thử với máy chủ HTTP thật chạy trong test."""
import hashlib
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from apps import gpu_installer as gi, offline_pack as op, resumable_download as rd
from tests.test_gpu_installer import setup_env  # noqa: F401
from tests.test_offline_pack import packs  # noqa: F401

DATA = bytes(range(256)) * 4000   # ~1 MB
NOP = lambda *_: None  # noqa: E731


class Cancelled(Exception):
    pass


@pytest.fixture
def server(monkeypatch):
    """`drop`: số byte gửi rồi cắt, mỗi yêu cầu lấy một giá trị; hết thì gửi đủ."""
    class S:
        files = {"/a": DATA}
        drop: list = []
        ranges: list = []
        ignore_range = False
        status = None

    class H(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            S.ranges.append(self.headers.get("Range"))
            if S.status or self.path not in S.files:
                return self.send_error(S.status or 404)
            data, start = S.files[self.path], 0
            if self.headers.get("Range") and not S.ignore_range:
                start = int(self.headers["Range"][6:-1])
                self.send_response(206)
                self.send_header("Content-Range", f"bytes {start}-{len(data) - 1}/{len(data)}")
            else:
                self.send_response(200)
            self.send_header("Content-Length", str(len(data) - start))
            self.end_headers()
            body = data[start:]
            self.wfile.write(body[:S.drop.pop(0)] if S.drop else body)
            self.close_connection = True

        def log_message(self, *_a):
            pass

    S.drop, S.ranges = [], []
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setattr(rd, "_wait", lambda _s, check: check())
    S.url = f"http://127.0.0.1:{httpd.server_port}"
    yield S
    httpd.shutdown()
    httpd.server_close()


def _entry(server, path="/a", data=DATA):
    return {"path": path[1:], "url": server.url + path, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def test_dut_nhieu_lan_van_xong_va_chi_tai_phan_con_thieu(server, tmp_path):
    server.drop = [300_000, 0, 200_000, 100_000]
    seen = []
    rd.fetch_all([_entry(server)], tmp_path, NOP, lambda *a: seen.append(a))
    assert (tmp_path / "a").read_bytes() == DATA
    assert server.ranges == [None, "bytes=300000-", "bytes=300000-", "bytes=500000-", "bytes=600000-"]
    assert any("tự nối lại" in name for _, _, name in seen)
    assert seen[-1][:2] == (len(DATA), len(DATA))


def test_huy_roi_tai_lai_thi_tiep_tuc(server, tmp_path):
    seen = []

    def cancel():
        if seen and seen[-1] > 100_000:
            raise Cancelled()

    with pytest.raises(Cancelled):
        rd.fetch_all([_entry(server)], tmp_path, cancel, lambda n, *_: seen.append(n))
    part = (tmp_path / "a.part").stat().st_size
    assert 0 < part < len(DATA) and rd.downloaded_bytes([_entry(server)], tmp_path) == part
    rd.fetch_all([_entry(server)], tmp_path, NOP, NOP)
    assert server.ranges[-1] == f"bytes={part}-" and (tmp_path / "a").read_bytes() == DATA


def test_may_chu_bo_qua_range_thi_ghi_lai_tu_dau(server, tmp_path):
    server.ignore_range = True
    (tmp_path / "a.part").write_bytes(DATA[:1000])
    rd.fetch_all([_entry(server)], tmp_path, NOP, NOP)
    assert (tmp_path / "a").read_bytes() == DATA


def test_phan_do_bi_hong_thi_tai_lai_mot_lan(server, tmp_path):
    (tmp_path / "a.part").write_bytes(b"x" * 1000)
    rd.fetch_all([_entry(server)], tmp_path, NOP, NOP)
    assert (tmp_path / "a").read_bytes() == DATA and server.ranges == ["bytes=1000-", None]


def test_file_tren_may_chu_sai_ma_thi_bao_loi(server, tmp_path):
    entry = {**_entry(server), "sha256": "0" * 64}
    with pytest.raises(rd.DownloadError, match="bị hỏng"):
        rd.fetch_all([entry], tmp_path, NOP, NOP)
    assert len(server.ranges) == 2 and not list(tmp_path.iterdir())


@pytest.mark.parametrize("status, tries, message", [(503, rd._MAX_IDLE_TRIES, "được giữ lại"), (404, 1, "không còn")])
def test_loi_keo_dai_thi_dung(server, tmp_path, status, tries, message):
    server.status = status
    (tmp_path / "a.part").write_bytes(DATA[:1000])
    with pytest.raises(rd.DownloadError, match=message):
        rd.fetch_all([_entry(server)], tmp_path, NOP, NOP)
    assert len(server.ranges) == tries
    assert (tmp_path / "a.part").read_bytes() == DATA[:1000]


def test_dang_tai_ma_rot_mang_thi_kien_nhan_hon(server, tmp_path):
    server.drop = [300_000] + [0] * (rd._MAX_IDLE_TRIES + 5)
    rd.fetch_all([_entry(server)], tmp_path, NOP, NOP)
    assert (tmp_path / "a").read_bytes() == DATA


def test_file_da_xong_thi_khong_tai_lai(server, tmp_path):
    (tmp_path / "a").write_bytes(DATA)
    rd.fetch_all([_entry(server)], tmp_path, NOP, NOP)
    assert server.ranges == []


def test_bo_cai_gpu_tai_theo_khoa_roi_cai_nhu_goi(server, setup_env, packs, monkeypatch):  # noqa: F811
    from types import SimpleNamespace

    venv, calls, _ = setup_env
    lock = op.gpu_lock()
    server.files = {f"/{n}": d for n, d in packs["gpu"].items()}
    for f in lock["files"]:
        f["url"] = f"{server.url}/{f['path']}"
    folder = venv.parent / "download"

    server.status = 503
    with pytest.raises(rd.DownloadError):
        gi.install_gpu_deps()
    assert calls == [] and folder.is_dir()

    # Phần đã tải được trừ vào dung lượng cần có, nếu không tải gần xong lại báo hết ổ.
    server.status = None
    folder.joinpath(lock["files"][1]["path"] + ".part").write_bytes(b"torch" * 50)
    monkeypatch.setattr(gi.shutil, "disk_usage", lambda _: SimpleNamespace(free=12 * 1024**3 - 250))
    gi._verify_cuda.side_effect = [ImportError("torch"), None]
    steps = []
    gi.install_gpu_deps(on_progress=steps.append)
    assert steps[0] == "Đang tải bộ hỗ trợ GPU..." and "bytes=250-" in server.ranges
    assert "--offline" in next(c for c in calls if c[1:3] == ["pip", "install"])
    assert gi.gpu_deps_ready() and not folder.exists()
