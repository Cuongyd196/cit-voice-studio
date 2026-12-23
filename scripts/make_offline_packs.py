"""Đóng gói bộ hỗ trợ GPU và các mô hình thành file zip để cài không cần mạng.

    python scripts/make_offline_packs.py              # liệt kê các gói
    python scripts/make_offline_packs.py zerotts gpu  # tạo gói theo khoá
    python scripts/make_offline_packs.py --lock ...   # ghi lại khoá của các gói nêu tên

Zip ra `dist/CIT-Voice-<gói>.zip`, đưa lên Drive hay chép qua USB đều được: app đối chiếu
SHA-256 với khoá nằm trong app (apps/offline_pack_lock.json) nên không cần tin nguồn. Tải
dở thì chạy lại là tải tiếp. Chỉ dùng thư viện chuẩn.

Khi nào ghi lại khoá: GPU - đổi phiên bản torch/transformers trong apps/gpu_installer.py
(cài thử qua mạng cho chạy được trước, khoá chốt đúng phiên bản trong gpu_venv). Mô hình -
trước mỗi bản phát hành, SAU khi chốt mô hình kèm bộ cài: khoá theo đúng phiên bản trong
models/hf_cache, để gói và mô hình kèm sẵn cùng một phiên bản.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import sys
import urllib.parse
import urllib.request
import zipfile
from fnmatch import fnmatch
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from apps import gpu_installer, model_catalog as mc, offline_pack  # noqa: E402

PLATFORM = "win32-amd64"
WHEEL_TAGS = ("cp312-cp312-win_amd64", "-abi3-win_amd64", "none-win_amd64", "py3-none-any")
_UA = {"User-Agent": "offline-pack-builder (python-urllib)"}
HUB = ROOT / "models" / "hf_cache" / "hub"
WORK = ROOT / "dist" / "offline-packs"
# Mã gói -> mô hình. Không có VieNeu int8 (kèm sẵn bộ cài) và Kokoro: Kokoro còn cần bộ
# tách âm GPL tải từ PyPI, có zip mô hình thì vẫn chưa chạy được nếu không có mạng.
MODEL_PACKS = {
    "vieneu-gpu": "VieNeu-TTS-v3-Turbo (GPU)",
    "vieneu-fp32": "VieNeu-TTS-v3-Turbo (fp32)",
    "d3-cpu": mc.D3_CPU_ID,
    "d3-gpu": mc.D3_GPU_ID,
    "zerotts": mc.ZEROTTS_ID,
    "bambu": mc.BAMBU_ID,
    "bambu-gpu": mc.BAMBU_GPU_ID,
    "bambu-full": mc.BAMBU_FULL_ID,
    "supertonic": mc.SUPERTONIC_ID,
    "vieneu-nano": "VieNeu-TTS-v3-Nano (preview)",
}


def _open(url: str, **headers):
    return urllib.request.urlopen(urllib.request.Request(url, headers={**_UA, **headers}), timeout=60)


def _pypi_wheel(name: str, version: str) -> dict:
    with _open(f"https://pypi.org/pypi/{name}/{version}/json") as r:
        files = [f for f in json.load(r)["urls"] if f["packagetype"] == "bdist_wheel"]
    for tag in WHEEL_TAGS:
        for f in files:
            if f["filename"].endswith(tag + ".whl"):
                return {"path": f["filename"], "url": f["url"], "size": f["size"],
                        "sha256": f["digests"]["sha256"]}
    raise SystemExit(f"Không có wheel Windows/py3.12 cho {name}=={version}")


def _pytorch_wheel(name: str, version: str) -> dict:
    with _open(f"{gpu_installer._PYTORCH_INDEX}/{name}/") as r:
        html = r.read().decode()
    filename = f"{name}-{version}-cp312-cp312-win_amd64.whl"
    m = re.search(re.escape(urllib.parse.quote(filename)) + r"#sha256=([0-9a-f]{64})", html)
    if not m:
        raise SystemExit(f"Không thấy {filename} trong kho PyTorch")
    url = f"{gpu_installer._PYTORCH_INDEX}/{urllib.parse.quote(filename)}"
    with urllib.request.urlopen(urllib.request.Request(url, headers=_UA, method="HEAD"), timeout=60) as r:
        size = int(r.headers["Content-Length"])
    return {"path": filename, "url": url, "size": size, "sha256": m[1]}


def _base_python(version: str) -> tuple[dict, str]:
    """Đúng gói mà bộ cài qua mạng dùng: uv cho địa chỉ, GitHub cho mã băm."""
    out = gpu_installer._run([gpu_installer.find_uv(), "python", "list", version,
                              "--only-downloads", "--output-format", "json"], lambda: None, timeout=120)
    chosen = gpu_installer._pick_download(json.loads(out), version)
    if not chosen:
        raise SystemExit(f"uv không có Python {version}")
    url = chosen["url"].replace(gpu_installer._ASTRAL_MIRROR, gpu_installer._GITHUB)
    folder, _, quoted = url.rpartition("/")
    name = urllib.parse.unquote(quoted)
    with _open(folder + "/SHA256SUMS") as r:
        sums = {n.lstrip("*"): h for h, n in (x.split() for x in r.read().decode().splitlines() if x.strip())}
    with _open(url) as r:
        size = int(r.headers["Content-Length"])
    return {"path": name, "url": url, "size": size, "sha256": sums[name]}, str(chosen["version"])


def lock_gpu() -> dict:
    site = gpu_installer._venv_site_packages(gpu_installer.gpu_venv_dir())
    if site is None or not gpu_installer.gpu_deps_ready():
        raise SystemExit("Chưa có gpu_venv chạy được để lấy phiên bản. Cài bộ GPU qua mạng trước.")
    home = gpu_installer._venv_home(gpu_installer.gpu_venv_dir())
    wheels = []
    for info in sorted(site.glob("*.dist-info")):
        name, version = info.name.removesuffix(".dist-info").rsplit("-", 1)
        find = _pytorch_wheel if name in ("torch", "torchaudio") else _pypi_wheel
        wheels.append(find(name, version))
        print(wheels[-1]["path"])
    python, version = _base_python(home.parent.name)
    return {"kind": "gpu",
            "id": f"gpu-cu128-torch{gpu_installer._TORCH_VERSION}-py{gpu_installer._runtime_tag()}-win-x64",
            "platform": PLATFORM, "runtime": gpu_installer._runtime_tag(), "python_version": version,
            "files": [python, *wheels]}


def lock_model(code: str) -> dict:
    spec = mc.get(MODEL_PACKS[code])
    repos, files = {}, {}
    for src in spec.sources:
        folder = "models--" + src.repo.replace("/", "--")
        ref = HUB / folder / "refs" / "main"
        sha = src.revision or (ref.read_text().strip() if ref.is_file() else None)
        with _open(f"https://huggingface.co/api/models/{src.repo}"
                   + (f"/revision/{sha}" if sha else "") + "?blobs=true") as r:
            info = json.load(r)
        sha = info["sha"]
        repos[folder] = {"repo": src.repo, "sha": sha, "pinned": bool(src.revision)}
        # LICENSE của repo luôn đi cùng trọng số khi phát lại.
        patterns = (*src.allow_patterns, "LICENSE")
        for f in info["siblings"]:
            rel = f["rfilename"]
            if not any(fnmatch(rel, p) for p in patterns):
                continue
            entry = {"path": f"{folder}/{rel}", "size": f["size"], "sha256": (f.get("lfs") or {}).get("sha256"),
                     "url": f"https://huggingface.co/{src.repo}/resolve/{sha}/{urllib.parse.quote(rel)}"}
            if not entry["sha256"]:  # file nhỏ: API chỉ cho mã git, phải tải về mà băm
                with _open(entry["url"]) as r:
                    data = r.read()
                assert len(data) == f["size"], rel
                entry["sha256"] = hashlib.sha256(data).hexdigest()
            files[entry["path"]] = entry
    print(code, len(files), "file", sum(f["size"] for f in files.values()) >> 20, "MB", flush=True)
    return {"kind": "model", "id": code, "model_id": spec.id, "repos": repos,
            "files": [files[p] for p in sorted(files)]}


def _sha256(path: Path) -> str:
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fetch(entry: dict, folder: Path, lock: dict) -> Path:
    dest = folder / entry["path"]
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    if lock["kind"] == "model" and not dest.exists():  # đã có trong cache máy dev thì khỏi tải
        repo, rel = entry["path"].split("/", 1)
        cached = HUB / repo / "snapshots" / lock["repos"][repo]["sha"] / rel
        if cached.is_file() and _sha256(cached) == entry["sha256"]:
            return cached
    if not dest.exists():
        for _ in range(20):
            have = part.stat().st_size if part.exists() else 0
            if have >= entry["size"]:
                break
            try:
                with _open(entry["url"], Range=f"bytes={have}-") as r, \
                        open(part, "ab" if r.status == 206 else "wb") as f:
                    while chunk := r.read(1 << 20):
                        f.write(chunk)
            except OSError as e:
                print(f"  đứt mạng ({e}), tải tiếp...", flush=True)
        part.replace(dest)
    if _sha256(dest) != entry["sha256"]:
        dest.unlink()
        raise SystemExit(f"{entry['path']} sai mã SHA-256, đã xoá. Chạy lại để tải lại.")
    print("OK", entry["path"], flush=True)
    return dest


def build(lock: dict) -> None:
    folder = WORK / lock["id"]
    files = [(fetch(e, folder, lock), e["path"]) for e in lock["files"]]
    out = ROOT / "dist" / f"CIT-Voice-{lock['id']}.zip"
    tmp = out.with_suffix(".zip.part")
    # Wheel và trọng số nén thêm gần như không nhỏ hơn: chỉ gộp lại.
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as z:
        for path, name in files:
            z.write(path, name)
        # App bỏ qua hai file này; giấy phép yêu cầu kèm khi phát lại.
        z.write(ROOT / "LICENSE", "LICENSE-Apache-2.0.txt")
        z.write(ROOT / "THIRD-PARTY-NOTICES.md", "THIRD-PARTY-NOTICES.md")
    tmp.replace(out)
    shutil.rmtree(folder, ignore_errors=True)
    print(f"{out}\n  {out.stat().st_size} byte, SHA-256 {_sha256(out)}", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("packs", nargs="*", help="gpu, all, hoặc: " + ", ".join(MODEL_PACKS))
    ap.add_argument("--lock", action="store_true", help="ghi lại khoá thay vì tạo zip")
    args = ap.parse_args()
    names = ["gpu", *MODEL_PACKS] if args.packs == ["all"] else args.packs
    unknown = set(names) - {"gpu", *MODEL_PACKS}
    if unknown:
        ap.error(f"không có gói {', '.join(sorted(unknown))}")
    saved = json.loads(offline_pack.LOCK_FILE.read_text(encoding="utf-8"))
    by_name = {"gpu" if p["kind"] == "gpu" else p["id"]: p for p in saved}
    if not names:
        for name, p in by_name.items():
            print(f"{name:12} {sum(f['size'] for f in p['files']) >> 20:5} MB")
    elif args.lock:
        for name in names:
            by_name[name] = lock_gpu() if name == "gpu" else lock_model(name)
        ordered = [by_name[n] for n in ("gpu", *MODEL_PACKS) if n in by_name]
        offline_pack.LOCK_FILE.write_text(json.dumps(ordered, indent=2) + "\n", encoding="utf-8", newline="\n")
        print("Đã ghi", offline_pack.LOCK_FILE)
    else:
        for name in names:
            build(by_name[name])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
