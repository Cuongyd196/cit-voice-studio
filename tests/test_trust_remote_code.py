"""Không chạy mã Python từ repo mô hình, trừ repo MOSS chính thức (GHSA-v89x-433c-4w5r).

Đọc mã bằng ast, không import: engine PyTorch import torch ở đầu file, mà bản cài mặc
định và máy CI không có torch.
"""
from __future__ import annotations

import ast
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "src" / "vieneu" / "_v3_turbo_engine" / "inference_v3_turbo.py"


def _py_files():
    for folder in ("src", "apps"):
        yield from (ROOT / folder).rglob("*.py")


def test_khong_noi_nao_bat_cung_trust_remote_code():
    bad = []
    for path in _py_files():
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if (isinstance(node, ast.keyword) and node.arg == "trust_remote_code"
                    and isinstance(node.value, ast.Constant) and node.value.value is True):
                bad.append(f"{path.relative_to(ROOT)}:{node.value.lineno}")
    assert not bad, f"trust_remote_code=True: {bad}"


def _moss_helper():
    tree = ast.parse(ENGINE.read_text(encoding="utf-8"))
    keep = [n for n in tree.body if (
        isinstance(n, ast.Assign) and any(getattr(t, "id", "") == "TRUSTED_MOSS_TOKENIZER" for t in n.targets)
    ) or (isinstance(n, ast.FunctionDef) and n.name == "moss_trust_remote_code")]
    ns: dict = {}
    exec(compile(ast.Module(body=keep, type_ignores=[]), str(ENGINE), "exec"), ns)  # noqa: S102 - mã của chính repo
    return ns["moss_trust_remote_code"]


def test_chi_tin_repo_moss_chinh_thuc():
    trust = _moss_helper()
    assert trust("OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano") is True
    for other in ("attacker/MOSS-Audio-Tokenizer-Nano", "OpenMOSS-Team/MOSS-Audio-Tokenizer-Nano-evil",
                  "openmoss-team/moss-audio-tokenizer-nano", r"C:\models\moss", "./moss", ""):
        assert trust(other) is False, other


def test_tokenizer_va_moss_dung_chinh_sach():
    src = ENGINE.read_text(encoding="utf-8")
    assert "AutoTokenizer.from_pretrained(tok_path, subfolder=tok_sub or \"\", trust_remote_code=False)" in src
    assert "trust_remote_code=moss_trust_remote_code(moss_tokenizer_path)" in src
