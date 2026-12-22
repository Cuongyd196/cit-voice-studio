"""Cài từ file có sẵn: gói giả vài byte, không mạng, không GPU."""
import hashlib
import io
import json
import tarfile
import time
import zipfile
from pathlib import Path

import pytest

from apps import gpu_installer as gi, model_catalog as mc, model_downloader as md, offline_pack as op
from tests.test_gpu_installer import EXE_REL, setup_env  # noqa: F401

NOP = lambda *_: None  # noqa: E731
TORCH = "torch-2.8.0+cu128-cp312-cp312-win_amd64.whl"
V3 = "models--o--v3"
CODEC = "models--o--codec"


def _python_tar() -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        info = tarfile.TarInfo(EXE_REL)
        info.size = 4
        tar.addfile(info, io.BytesIO(b"fake"))
    return buf.getvalue()


def _files(data: dict) -> list[dict]:
    return [{"path": n, "size": len(b), "sha256": hashlib.sha256(b).hexdigest()} for n, b in data.items()]


@pytest.fixture
def packs(monkeypatch):
    gpu = {"cpython.tar.gz": _python_tar(), TORCH: b"torch" * 100, "numpy-2.0-cp312-cp312-win_amd64.whl": b"numpy"}
    model = {f"{V3}/update/config.json": b"{}", f"{V3}/update/model.safetensors": b"w" * 500,
             f"{CODEC}/config.json": b"{codec}"}
    locks = [
        {"kind": "gpu", "id": "gpu", "python_version": "3.12.9", "files": _files(gpu)},
        {"kind": "model", "id": "v3-gpu", "model_id": "VieNeu-TTS-v3-Turbo (GPU)", "files": _files(model),
         "repos": {V3: {"sha": "new", "pinned": False}, CODEC: {"sha": "fix", "pinned": True}}},
    ]
    monkeypatch.setattr(op, "locks", lambda: locks)
    return {"gpu": gpu, "model": model}


def _folder(path: Path, data: dict) -> Path:
    for name, content in data.items():
        (path / name).parent.mkdir(parents=True, exist_ok=True)
        (path / name).write_bytes(content)
    return path


def _zip(path: Path, data: dict, prefix: str = "") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(path, "w") as z:
        for name, content in data.items():
            z.writestr(prefix + name, content)
    return path


def _layout(kind: str, src: Path, data: dict) -> Path:
    """Các kiểu người dùng hay có trong tay."""
    if kind == "zip":
        return _zip(src / "goi (1).zip", data)
    if kind == "zip co thu muc":
        return _zip(src / "goi.zip", data, "goi/")
    if kind == "thu muc":
        return _folder(src, data)
    if kind == "thu muc con":
        _folder(src / "goi", data)
    else:
        _zip(src / "goi.zip", data)
    return src


LAYOUTS = ["zip", "zip co thu muc", "thu muc", "thu muc con", "thu muc chua zip"]


@pytest.mark.parametrize("kind", LAYOUTS)
def test_goi_gpu_khong_cham_mang(setup_env, packs, tmp_path, kind):  # noqa: F811
    venv, calls, _ = setup_env
    source = _layout(kind, tmp_path / "tải về", packs["gpu"])
    seen = []
    [hit] = op.find(source)
    gi.install_gpu_deps(pack=hit, on_bytes=lambda *a: seen.append(a))

    assert not any(c[1:3] == ["python", "list"] or "--index-url" in c for c in calls)
    gi._download.assert_not_called()
    install = next(c for c in calls if c[1:3] == ["pip", "install"])
    assert {"--offline", "--no-index", "--no-deps", "--require-hashes"} <= set(install)
    assert gi.gpu_deps_ready()
    assert seen[-1][0] == seen[-1][1] == sum(map(len, packs["gpu"].values()))
    assert not (venv.parent / "offline-pack").exists()
    assert source.exists()  # không xoá gói của người dùng


@pytest.mark.parametrize("as_zip", [True, False])
@pytest.mark.parametrize("bad", [b"TORCH" * 100, b"torch" * 99, b"torch" * 101])
def test_goi_gpu_bi_sua_thi_khong_dung_toi_venv(setup_env, packs, tmp_path, as_zip, bad):  # noqa: F811
    venv, calls, _ = setup_env
    data = {**packs["gpu"], TORCH: bad}
    source = _zip(tmp_path / "s" / "a.zip", data) if as_zip else _folder(tmp_path / "s", data)
    with pytest.raises(op.PackError, match="bị hỏng hoặc đã bị sửa"):
        gi.install_gpu_deps(pack=op.find(source)[0])
    assert calls == [] and not venv.exists() and not (venv.parent / "offline-pack").exists()


@pytest.mark.parametrize("kind", LAYOUTS)
def test_goi_mo_hinh_vao_dung_cache(packs, tmp_path, kind):
    hub = tmp_path / "hf" / "hub"
    source = _layout(kind, tmp_path / "tải về", packs["model"])
    [hit] = op.find(source)
    op.install_model(hit, hub, NOP, NOP)
    assert (hub / V3 / "snapshots/new/update/model.safetensors").read_bytes() == b"w" * 500
    assert (hub / CODEC / "snapshots/fix/config.json").read_bytes() == b"{codec}"
    assert (hub / V3 / "refs/main").read_text() == "new"
    assert not (hub / CODEC / "refs").exists()  # repo ghim sha: app không hỏi refs/main
    assert not (hub.parent / "offline-pack").exists()
    if source.is_dir():
        assert any(source.rglob("*.safetensors")) or any(source.rglob("*.zip"))


def test_mo_hinh_cu_cung_repo_van_con_sau_khi_doi_ban(packs, tmp_path):
    """VieNeu int8 đang có ở bản "old"; cài gói GPU bản "new" không được làm mất int8."""
    hub = tmp_path / "hub"
    _folder(hub / V3 / "snapshots/old", {"onnx_int8/a.onnx": b"int8", "update/config.json": b"cu"})
    _folder(hub / V3, {"refs/main": b"old"})
    op.install_model(op.find(_zip(tmp_path / "a.zip", packs["model"]))[0], hub, NOP, NOP)
    new = hub / V3 / "snapshots/new"
    assert (hub / V3 / "refs/main").read_text() == "new"
    assert (new / "onnx_int8/a.onnx").read_bytes() == b"int8"
    assert (new / "update/config.json").read_bytes() == b"{}"  # file của gói luôn thắng


def test_goi_mo_hinh_hong_thi_cache_nguyen(packs, tmp_path):
    hub = tmp_path / "hub"
    _folder(hub / V3, {"refs/main": b"old", "snapshots/old/x": b"x"})
    data = {**packs["model"], f"{CODEC}/config.json": b"{CODEC}"}
    with pytest.raises(op.PackError, match="đã bị sửa"):
        op.install_model(op.find(_zip(tmp_path / "a.zip", data))[0], hub, NOP, NOP)
    assert {p.relative_to(hub).as_posix() for p in hub.rglob("*") if p.is_file()} == {
        f"{V3}/refs/main", f"{V3}/snapshots/old/x"}


def test_file_dang_mo_ma_dung_roi_thi_khong_ghi_de(packs, tmp_path):
    """Bộ giải mã dùng chung đang được mô hình hiện tại mở; Windows cấm ghi đè."""
    hub = tmp_path / "hub"
    shared = hub / CODEC / "snapshots/fix/config.json"
    _folder(hub, {f"{CODEC}/snapshots/fix/config.json": b"{codec}"})
    with open(shared, "rb"):
        op.install_model(op.find(_zip(tmp_path / "a.zip", packs["model"]))[0], hub, NOP, NOP)
    assert (hub / V3 / "refs/main").exists()


def test_thu_muc_nhieu_goi_thi_lay_het(packs, tmp_path):
    _zip(tmp_path / "s/a.zip", packs["gpu"])
    _zip(tmp_path / "s/b.zip", packs["model"])
    _zip(tmp_path / "s/b (1).zip", packs["model"])
    (tmp_path / "s/hỏng.zip").write_bytes(b"PK")
    assert [h.lock["id"] for h in op.find(tmp_path / "s")] == ["gpu", "v3-gpu"]


def test_bao_loi_dung_nguyen_nhan(packs, tmp_path):
    broken = tmp_path / "x" / "dở.zip"
    broken.parent.mkdir()
    broken.write_bytes(_zip(tmp_path / "ok.zip", packs["gpu"]).read_bytes()[:200])
    for source in (broken, broken.parent):
        with pytest.raises(op.PackError, match="chưa tải xong"):
            op.find(source)
    with pytest.raises(op.PackError, match="không phải gói"):
        op.find(_zip(tmp_path / "khac.zip", {"a.txt": b"x"}))
    packs["gpu"].pop("numpy-2.0-cp312-cp312-win_amd64.whl")
    with pytest.raises(op.PackError, match="thiếu 1 file, ví dụ numpy"):
        op.find(_folder(tmp_path / "thieu", packs["gpu"]))
    with pytest.raises(op.PackError, match="Không tìm thấy"):
        op.find(tmp_path / "khong-co")


def test_file_la_trong_zip_khong_ghi_ra_dia(packs, tmp_path):
    source = _zip(tmp_path / "a.zip", {**packs["model"], "../../evil.txt": b"x", "la.exe": b"x"})
    out = op.prepare(op.find(source)[0], tmp_path / "out" / "staging", NOP, NOP)
    assert {p.relative_to(out).as_posix() for p in out.rglob("*") if p.is_file()} == set(packs["model"])
    assert not list(tmp_path.rglob("evil.txt"))


def test_khoa_that_khop_bo_cai_va_danh_muc():
    packs = json.loads(op.LOCK_FILE.read_text(encoding="utf-8"))
    for p in packs:
        assert len({f["path"] for f in p["files"]}) == len(p["files"])
        for f in p["files"]:
            assert len(f["sha256"]) == 64 and f["url"].startswith("https://")
            assert ".." not in f["path"].split("/") and "\\" not in f["path"] and ":" not in f["path"]

    [gpu] = [p for p in packs if p["kind"] == "gpu"]
    reqs = op.requirements(gpu)
    for want in (f"torch=={gi._TORCH_VERSION}+cu128 ", f"torchaudio=={gi._TORCHAUDIO_VERSION}+cu128 ",
                 "transformers==4.57.6 ", "safetensors=="):
        assert want in reqs

    for p in (p for p in packs if p["kind"] == "model"):
        spec, have = mc.get(p["model_id"]), {f["path"] for f in p["files"]}
        for src in spec.sources:
            folder = "models--" + src.repo.replace("/", "--")
            repo = p["repos"][folder]
            assert repo["pinned"] == bool(src.revision)
            assert src.revision in (None, repo["sha"])
            # Đủ mọi file app dùng để xét "đã tải".
            assert {f"{folder}/{m}" for m in src.marker_paths} <= have


def _wait():
    for _ in range(500):
        if md.get_state()["state"] != "downloading":
            return md.get_state()
        time.sleep(0.01)
    raise AssertionError("không kết thúc")


def test_trang_thai_cai_tu_file(monkeypatch, setup_env, packs, tmp_path):  # noqa: F811
    from huggingface_hub import constants

    monkeypatch.setattr(constants, "HF_HUB_CACHE", str(tmp_path / "hf" / "hub"))
    monkeypatch.setattr(mc, "check_has_physical_nvidia_gpu", lambda: True)
    _zip(tmp_path / "s/a.zip", packs["gpu"])
    model_zip = _zip(tmp_path / "s/b.zip", packs["model"])
    md._reset_state()
    try:
        assert md.start_offline_pack(str(tmp_path / "s")) == (True, "")
        st = _wait()
        assert (st["state"], st["task"], st["model_id"]) == ("ready", "offline_pack", None)
        assert "Bộ hỗ trợ GPU, VieNeu-TTS v3 Turbo (GPU" in st["message"]

        monkeypatch.setattr(mc, "check_has_physical_nvidia_gpu", lambda: False)
        md.start_offline_pack(str(tmp_path / "s/a.zip"))
        assert "không có card NVIDIA" in _wait()["message"]
        md.start_offline_pack(str(model_zip))  # mô hình thì không cần card
        assert _wait()["state"] == "ready"
        md.start_offline_pack(str(tmp_path / "khong-co"))
        assert "Không tìm thấy" in _wait()["message"]

        md._set_state(state="downloading")
        assert md.start_offline_pack(str(model_zip))[0] is False
    finally:
        md._reset_state()


def test_api_chi_nhan_tu_may_nay(monkeypatch):
    from fastapi.testclient import TestClient

    from apps import web_stream

    calls = []
    monkeypatch.setattr(md, "start_offline_pack", lambda p: (calls.append(p), (True, ""))[1])
    client = TestClient(web_stream.app, base_url="http://127.0.0.1", client=("127.0.0.1", 5))
    r = client.post("/api/models/install-pack", json={"path": "C:/a.zip"},
                    headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and calls == []
    assert client.post("/api/models/install-pack", json={"path": "C:/a.zip"}).status_code == 202
    assert calls == ["C:/a.zip"]
