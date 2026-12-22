"""Từ điển phát âm dạng Excel: CSV mở trong Excel hay dồn cả ba cột vào cột A."""
import io
import re
import zipfile
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from apps import dictionary_xlsx as dx
from apps import pronunciation_settings as ps

ENTRIES = [
    {"word": "KTX", "reading": "ký túc xá", "match_case": True},
    {"word": "Facebook", "reading": "phây búc", "match_case": False},
    {"word": "R&D", "reading": "a <en> \"đi\"", "match_case": True},
    {"word": "108", "reading": "một linh tám", "match_case": True},
]
ROWS = [list(dx.HEADER)] + [[e["word"], e["reading"], "có" if e["match_case"] else "không"] for e in ENTRIES]


@pytest.fixture
def client():
    app = FastAPI()
    app.include_router(ps.router)
    return TestClient(app)


def _zip(parts):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as zf:
        for name, data in parts.items():
            zf.writestr(name, data)
    return out.getvalue()


def _workbook(sheet, shared="", target="worksheets/sheet7.xml"):
    m, r = dx._MAIN, dx._REL
    return _zip({
        "xl/workbook.xml": f'<workbook xmlns="{m}" xmlns:r="{r}"><sheets><sheet name="x" sheetId="1" r:id="a"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": f'<Relationships xmlns="{dx._PKG_REL}"><Relationship Id="a" Target="{target}"/></Relationships>',
        "xl/worksheets/sheet7.xml": f'<worksheet xmlns="{m}"><sheetData>{sheet}</sheetData></worksheet>',
        "xl/sharedStrings.xml": f'<sst xmlns="{m}">{shared}</sst>',
    })


def test_xuat_roi_nhap_lai_giu_nguyen(client):
    r = client.post("/api/pronunciations/export-xlsx", json={"entries": ENTRIES})
    assert r.status_code == 200 and "spreadsheetml" in r.headers["content-type"]
    back = client.post("/api/pronunciations/read-xlsx", files={"file": ("a.xlsx", r.content)})
    assert back.json()["rows"] == ROWS


def test_file_xuat_de_dien_cot_rong_co_danh_sach_chon():
    with zipfile.ZipFile(io.BytesIO(dx.write_xlsx(ENTRIES))) as zf:
        sheet = zf.read("xl/worksheets/sheet1.xml").decode()
    assert sheet.count("<col ") == 3 and '"có,không"' in sheet and 'state="frozen"' in sheet


def test_ky_tu_dieu_khien_khong_lam_hong_file():
    data = dx.write_xlsx([{"word": "A\x07B", "reading": "x\x00y", "match_case": True}])
    assert dx.read_xlsx(data)[1] == ["AB", "xy", "có"]


@pytest.mark.parametrize("target", ["worksheets/sheet7.xml", "/xl/worksheets/sheet7.xml"])
def test_doc_file_excel_luu_lai(target):
    # Excel lưu chữ vào bảng chung, bỏ ô trống và dòng trống, có chữ định dạng từng phần.
    shared = "<si><t>KTX</t></si><si><r><t>ký </t></r><r><t>túc xá</t></r><rPh><t>BỎ</t></rPh></si>"
    sheet = ('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
             '<row r="4"><c r="A4"><v>108</v></c><c r="C4" t="b"><v>0</v></c><c r="AA4"><v>9</v></c></row>')
    assert dx.read_xlsx(_workbook(sheet, shared, target)) == [
        ["KTX", "ký túc xá", ""], ["", "", ""], ["", "", ""], ["108", "", "không"]]


@pytest.mark.parametrize("data", [
    b"", b"\xd0\xcf\x11\xe0 file xls cu", _zip({"word/document.xml": "<a/>"}),
    _workbook('<row r="1"><c r="A1" t="s"><v>5</v></c></row>'),
])
def test_file_hong_bao_loi_de_hieu(client, data):
    r = client.post("/api/pronunciations/read-xlsx", files={"file": ("a.xlsx", data)})
    assert r.status_code == 400 and ".xlsx" in r.json()["detail"]


def test_chan_file_qua_nhieu_dong():
    with pytest.raises(dx.XlsxError, match="quá nhiều dòng"):
        dx.read_xlsx(_workbook('<row r="1048576"><c r="A1048576"><v>1</v></c></row>'))


def test_bo_tu_co_san_trong_app_khop_file_tren_repo():
    root = Path(__file__).resolve().parents[1]
    ts = (root / "app-desktop/cit-voice-app/src/features/tts/pronunciation-csv.ts").read_text(encoding="utf-8")
    block = ts.split("STARTER_ENTRIES: PronunciationEntry[] = [")[1].split("];")[0]
    found = [[w, r, "có" if c == "true" else "không"] for w, r, c in
             re.findall(r'word: "([^"]+)",\s*reading: "([^"]+)",\s*match_case: (\w+)', block)]
    csv = (root / "docs/tu-dien/tu-dien-viet-tat-va-cong-nghe.csv").read_text(encoding="utf-8-sig")
    assert found == [line.split(",") for line in csv.splitlines()[1:]]
