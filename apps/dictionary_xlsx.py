"""Đọc/ghi từ điển phát âm dạng Excel (.xlsx) - chỉ dùng thư viện chuẩn.

Vì sao không chỉ dùng CSV: Excel tách cột CSV theo cài đặt vùng của Windows, nên trên
nhiều máy cả ba cột dồn vào cột A; CSV cũng không giữ được độ rộng cột. Không dùng
openpyxl để khỏi thêm thư viện vào bản .exe (như ``vieneu_utils/docx_extract.py``).
"""
from __future__ import annotations

import io
import posixpath
import re
import xml.etree.ElementTree as ET
import zipfile
from typing import Iterable, List, Sequence
from xml.sax.saxutils import escape

HEADER = ("Từ gốc", "Cách đọc", "Phân biệt hoa thường")
GUIDE = (
    "Cách điền",
    "Mỗi dòng ở trang \"Từ điển\" là một từ.",
    "Từ gốc: từ máy đọc sai, ví dụ KTX. Tối đa 64 ký tự.",
    "Cách đọc: viết bằng chữ tiếng Việt, ví dụ ký túc xá. Tối đa 200 ký tự.",
    "Phân biệt hoa thường: chọn \"có\" thì AI khác ai; chọn \"không\" thì viết kiểu nào cũng đọc giống nhau. "
    "Bỏ trống là \"có\".",
    "Điền xong thì lưu file, mở Từ điển trong app, bấm Nhập file rồi bấm Lưu từ điển.",
    "Từ đã có trong app sẽ được cập nhật theo file.",
)

# Ô nhập được kẻ sẵn và có danh sách có/không tới dòng này.
_LAST_ROW = 2001
_BLANK_ROWS = 50
MAX_FILE_BYTES = 5 * 1024 * 1024
MAX_XML_BYTES = 32 * 1024 * 1024
MAX_ROWS = 20_000
_COLUMNS = 3

_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
_PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships"
_N = f"{{{_MAIN}}}"
_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
# Ký tự điều khiển không được có trong XML: Excel báo file hỏng.
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]")
_CELL_REF = re.compile(r"([A-Z]+)(\d+)$")

_BAD_FILE = "File không phải Excel (.xlsx) hợp lệ. Nếu là file .xls cũ, hãy mở bằng Excel rồi lưu lại dạng .xlsx."


class XlsxError(ValueError):
    """File không đọc được - câu tiếng Việt, hiển thị thẳng cho người dùng."""


# ---------------------------------------------------------------------------
# Ghi
# ---------------------------------------------------------------------------
_STYLES = f"""{_XML}<styleSheet xmlns="{_MAIN}">
<fonts count="3"><font><sz val="12"/><name val="Calibri"/></font>
<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="14"/><color rgb="FF0F766E"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>
<border>{"".join(f'<{s} style="thin"><color rgb="FFD1D5DB"/></{s}>' for s in ("left", "right", "top", "bottom"))}<diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>"""

_CONTENT_TYPES = f"""{_XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>"""

_ROOT_RELS = f"""{_XML}<Relationships xmlns="{_PKG_REL}">
<Relationship Id="rId1" Type="{_REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>"""

_WORKBOOK = f"""{_XML}<workbook xmlns="{_MAIN}" xmlns:r="{_REL}"><sheets>
<sheet name="Từ điển" sheetId="1" r:id="rId1"/><sheet name="Hướng dẫn" sheetId="2" r:id="rId2"/></sheets></workbook>"""

_WORKBOOK_RELS = f"""{_XML}<Relationships xmlns="{_PKG_REL}">
<Relationship Id="rId1" Type="{_REL}/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="{_REL}/worksheet" Target="worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="{_REL}/styles" Target="styles.xml"/></Relationships>"""


def _cell(ref: str, text: str, style: int) -> str:
    if not text:
        return f'<c r="{ref}" s="{style}"/>'
    text = escape(_CONTROL.sub("", text))
    return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>'


def _dictionary_sheet(rows: Sequence[Sequence[str]]) -> str:
    body = ['<row r="1" ht="26" customHeight="1">'
            + "".join(_cell(f"{c}1", h, 1) for c, h in zip("ABC", HEADER)) + "</row>"]
    for i, row in enumerate([*rows, *([("", "", "")] * _BLANK_ROWS)], start=2):
        body.append(f'<row r="{i}">' + "".join(
            _cell(f"{c}{i}", v, s) for c, v, s in zip("ABC", row, (2, 2, 3))) + "</row>")
    return f"""{_XML}<worksheet xmlns="{_MAIN}">
<sheetViews><sheetView tabSelected="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="20" customHeight="1"/>
<cols><col min="1" max="1" width="24" customWidth="1"/><col min="2" max="2" width="44" customWidth="1"/><col min="3" max="3" width="28" customWidth="1"/></cols>
<sheetData>{"".join(body)}</sheetData>
<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Phân biệt hoa thường" error="Chỉ chọn có hoặc không." sqref="C2:C{max(_LAST_ROW, len(rows) + 1)}"><formula1>"có,không"</formula1></dataValidation></dataValidations>
</worksheet>"""


def _guide_sheet() -> str:
    rows = "".join(f'<row r="{i}">{_cell(f"A{i}", text, 4 if i == 1 else 5)}</row>'
                   for i, text in enumerate(GUIDE, start=1))
    return (f'{_XML}<worksheet xmlns="{_MAIN}"><cols><col min="1" max="1" width="90" customWidth="1"/></cols>'
            f"<sheetData>{rows}</sheetData></worksheet>")


def write_xlsx(entries: Iterable[dict]) -> bytes:
    """File Excel gồm trang "Từ điển" (kẻ sẵn dòng trống để điền thêm) và trang "Hướng dẫn"."""
    rows = [(e["word"], e["reading"], "có" if e.get("match_case", True) else "không") for e in entries]
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, data in (
            ("[Content_Types].xml", _CONTENT_TYPES), ("_rels/.rels", _ROOT_RELS),
            ("xl/workbook.xml", _WORKBOOK), ("xl/_rels/workbook.xml.rels", _WORKBOOK_RELS),
            ("xl/styles.xml", _STYLES), ("xl/worksheets/sheet1.xml", _dictionary_sheet(rows)),
            ("xl/worksheets/sheet2.xml", _guide_sheet()),
        ):
            zf.writestr(name, data.encode("utf-8"))
    return out.getvalue()


# ---------------------------------------------------------------------------
# Đọc
# ---------------------------------------------------------------------------
def _xml(zf: zipfile.ZipFile, name: str) -> ET.Element | None:
    try:
        info = zf.getinfo(name)
    except KeyError:
        return None
    if info.file_size > MAX_XML_BYTES:
        raise XlsxError("File Excel quá lớn. Hãy chỉ giữ trang từ điển rồi thử lại.")
    return ET.fromstring(zf.read(info))


def _text(node: ET.Element) -> str:
    """Chữ của một ô, gồm cả ô định dạng từng phần; bỏ phiên âm (rPh) của Excel."""
    parts = [t.text or "" for t in node.findall(f"{_N}t")]
    parts += [t.text or "" for t in node.findall(f"{_N}r/{_N}t")]
    return "".join(parts)


def _first_sheet(zf: zipfile.ZipFile) -> ET.Element | None:
    """Trang đầu tiên theo thứ tự trên thanh trang (người dùng có thể đã đổi tên trang)."""
    workbook, rels = _xml(zf, "xl/workbook.xml"), _xml(zf, "xl/_rels/workbook.xml.rels")
    if workbook is None or rels is None:
        return None
    sheet = workbook.find(f"{_N}sheets/{_N}sheet")
    rid = sheet.get(f"{{{_REL}}}id") if sheet is not None else None
    for rel in rels:
        if rel.get("Id") == rid:
            target = rel.get("Target", "")
            path = target.lstrip("/") if target.startswith("/") else posixpath.normpath(f"xl/{target}")
            return _xml(zf, path)
    return None


def _value(cell: ET.Element, shared: List[str]) -> str:
    kind = cell.get("t")
    if kind == "inlineStr":
        inline = cell.find(f"{_N}is")
        return _text(inline) if inline is not None else ""
    raw = cell.findtext(f"{_N}v") or ""
    if kind == "s":
        return shared[int(raw)] if raw else ""
    if kind == "b":
        return "có" if raw == "1" else "không"
    return "" if kind == "e" else raw


def read_xlsx(data: bytes) -> List[List[str]]:
    """Các dòng (3 cột đầu) của trang đầu tiên; giữ dòng trống để số dòng khớp với Excel."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            sheet = _first_sheet(zf)
            if sheet is None:
                raise XlsxError(_BAD_FILE)
            table = _xml(zf, "xl/sharedStrings.xml")
            shared = [_text(si) for si in table.findall(f"{_N}si")] if table is not None else []
            rows: List[List[str]] = []
            for row in sheet.iterfind(f"{_N}sheetData/{_N}row"):
                cells = [""] * _COLUMNS
                column = -1
                for cell in row.findall(f"{_N}c"):
                    ref = _CELL_REF.match(cell.get("r", ""))
                    column += 1
                    if ref:
                        column = 0
                        for ch in ref[1]:
                            column = column * 26 + ord(ch) - 64
                        column -= 1
                    if column < _COLUMNS:
                        cells[column] = _value(cell, shared)
                if not any(c.strip() for c in cells):
                    continue
                number = int(row.get("r") or len(rows) + 1)
                if number > MAX_ROWS:
                    raise XlsxError(f"File Excel có quá nhiều dòng (tối đa {MAX_ROWS}).")
                while len(rows) < number - 1:
                    rows.append([""] * _COLUMNS)
                rows.append(cells)
            return rows
    except XlsxError:
        raise
    except (zipfile.BadZipFile, ET.ParseError, ValueError, IndexError, KeyError,
            RuntimeError, NotImplementedError, OSError, EOFError) as e:
        raise XlsxError(_BAD_FILE) from e
