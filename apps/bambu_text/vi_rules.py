# Chép nguyên văn từ Biubiu82/bambu-breeze (Apache-2.0, xem LICENSE cùng thư mục).
"""Vietnamese pre-normalization rules (14/12), run before sea-g2p's Normalizer.

sea-g2p reads most numbers/dates/units well; these fix the cases it got wrong in the hard-text check:
  1.500k -> một triệu năm trăm nghìn   (k = nghìn)        3x -> ba lần          #1 -> số một
  1/2 triệu -> nửa triệu, 2/3 tỷ -> hai phần ba tỷ (fraction before a magnitude/unit word; dates untouched)
  Q3/2024 -> quý 3 năm 2024             $15 -> 15 đô la, 3,2 tỷ USD -> 3,2 tỷ đô la
"""
from __future__ import annotations

import re

_NUM = r"\d{1,3}(?:\.\d{3})+|\d+(?:,\d+)?"


def _to_float(s: str) -> float:
    return float(s.replace(".", "").replace(",", ".")) if "," in s else float(s.replace(".", ""))


def _fmt(v: float) -> str:
    if abs(v - round(v)) < 1e-9:
        return f"{int(round(v)):,}".replace(",", ".")
    return f"{v:.3f}".rstrip("0").replace(".", ",")


def _k(m):                                     # 1.500k / 50k / 2,5k -> value x 1000
    return _fmt(_to_float(m.group(1)) * 1000)


_MAG = r"(?:triệu|tỷ|tỉ|nghìn|ngàn|trăm|giờ|tiếng|phút|ngày|tháng|năm|cân|ký|kg|lít|mét|km|cốc|chén|bát)"


def _frac(m):
    a, b = int(m.group(1)), int(m.group(2))
    if (a, b) == (1, 2):
        return "nửa "
    return f"{a} phần {b} "


_ROMAN = {"II": 2, "III": 3, "IV": 4, "VI": 6, "VII": 7, "VIII": 8, "IX": 9, "XI": 11, "XII": 12, "XIII": 13,
          "XIV": 14, "XV": 15, "XVI": 16, "XVII": 17, "XVIII": 18, "XIX": 19, "XX": 20, "XXI": 21}


def _phone(m):                                 # hotline / phone numbers: digit by digit, groups kept as pauses
    return ", ".join(" ".join(g) for g in re.split(r"[\s.]+", m.group(0)))


RULES_EARLY = [
    (re.compile(r"\bsố\s*#\s?"), "số "),                                             # "số #5" -> "số 5"
    (re.compile(r"(?<![\w])(\d+),(\d+)\s?tr(?![\w])"), r"\1,\2 triệu"),               # 1,2tr
    (re.compile(r"(?<![\w.,])(\d+),(\d{3})(?![\d.,])"), r"\1 phẩy \2"),                  # 42,195 = decimal
    (re.compile(r"\b(?:0\d{2,3}|1[89]00)[\s.]?\d{3,4}(?:[\s.]?\d{3,4})?\b"), _phone),   # 0912 345 678, 1900 1234
    (re.compile(r"\b(tỷ số|tỉ số|thắng|thua|hòa|hoà)([^.,;!?\d]{0,20}?)(\d{1,2})\s*[-–]\s*(\d{1,2})\b", re.I), r"\1\2\3 \4"),
    (re.compile(r"\bU\s?(\d)(\d)\b"), r"U \1 \2"),
    (re.compile(r"\b(đến|từ|trước|sau|hết|tới|vào|hạn)\s+(\d{1,2})/(\d{1,2})(?![/\d])"), r"\1 ngày \2/\3"),
    (re.compile(r"\b(khoảng|gần|chừng|chiếm|còn|tới|chỉ|là|có)\s+(\d{1,2})/(\d{1,2})(?![/\d])(?!\s*(?:năm|\d))"),
     lambda m: f"{m.group(1)} " + ("nửa" if (m.group(2), m.group(3)) == ("1", "2") else f"{m.group(2)} phần {m.group(3)}")),
    (re.compile(r"\bQL\s?(?=\d)"), "quốc lộ "), (re.compile(r"\bTL\s?(?=\d)"), "tỉnh lộ "),
    (re.compile(r"\bSG\b"), "Sài Gòn"),
    (re.compile(r"(?<=[A-ZÀ-Ỹa-zà-ỹ] )(" + "|".join(sorted(_ROMAN, key=len, reverse=True)) + r")\b"), lambda m: str(_ROMAN[m.group(1)])),
]

_R_SCORE, _R_HALF = RULES_EARLY[4], RULES_EARLY[7]
_R_TIMES = (re.compile(r"(?<![\w.,])(\d+)\s?[xX](?![\w\d])"), r"\1 lần")
RULES = RULES_EARLY + [
    (re.compile(r"(?<![\w.,])(" + _NUM + r")\s?[kK](?![\w])"), _k),
    _R_TIMES,
    (re.compile(r"#\s?(\d+)"), r"số \1"),
    (re.compile(r"(?<![\w/])(\d{1,2})/(\d{1,2})\s+(?=" + _MAG + r"(?![\w]))"), _frac),
    (re.compile(r"\b[Qq]([1-4])\s?/\s?(\d{4})\b"), r"quý \1 năm \2"),
    (re.compile(r"\b[Qq]([1-4])\b"), r"quý \1"),
    (re.compile(r"\$\s?(" + _NUM + r")"), r"\1 đô la"),
    (re.compile(r"(?<=\d)\s?(?:USD|usd)\b|\bUSD\b"), r" đô la"),
]


# ---- set60 fixes (14/12 chiều): truyện/hành chính/hóa học/đơn vị/khoảng/mã/tiền/lịch. Run before math detection.
_LETTER = {"a": "a", "b": "bê", "c": "xê", "d": "đê", "đ": "đê", "e": "e", "f": "ép", "g": "giê", "h": "hát", "i": "i", "j": "gi", "k": "ca",
           "l": "lờ", "m": "mờ", "n": "nờ", "o": "ô", "p": "pê", "q": "quy", "r": "rờ", "s": "ét", "t": "tê", "u": "u", "v": "vê",
           "w": "vê kép", "x": "ích", "y": "i", "z": "dét"}
_ELEM = set("H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Ag Sn I Ba Pt Au Hg Pb U".split())
_DIG = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"]
_CHEM_RE = re.compile(r"(?<![\w])((?:[A-Z][a-z]?[0-9₀-₉]*){2,})(?![\w])")


def _chem(m):                                  # H₂SO₄ -> hát hai ét ô bốn ; NaCl -> nờ a xê lờ ; only real element symbols
    tok = m.group(1); parts = re.findall(r"([A-Z][a-z]?)([0-9₀-₉]*)", tok)
    if "".join(a + b for a, b in parts) != tok or not all(a in _ELEM for a, _ in parts) or any(len(b) > 2 for _, b in parts):
        return tok
    if not (any(b for _, b in parts) or any(len(a) == 2 for a, _ in parts)):
        return tok                             # "CP", "HCM"... plain capitals: not a formula
    out = []
    for a, b in parts:
        out += [_LETTER[c.lower()] for c in a]
        if b: out.append(b.translate(str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")))
    return " ".join(out)


_NOT_MODEL = {"USD", "VND", "VNĐ", "EUR", "GBP", "JPY", "GDP", "CPI", "TP", "QL", "TL", "KM", "COVID", "SEA"}


def _model(m):                                 # RTX 3060 -> RTX ba không sáu không (model numbers, digit by digit)
    if m.group(1) in _NOT_MODEL:
        return m.group(0)
    return m.group(1) + " " + " ".join(_DIG[int(c)] for c in m.group(2))


_WD = {"2": "thứ hai", "3": "thứ ba", "4": "thứ tư", "5": "thứ năm", "6": "thứ sáu", "7": "thứ bảy"}
_MUL = {"K": "nghìn", "k": "nghìn", "M": "triệu", "B": "tỷ", "tr": "triệu"}

RULES_SET60 = [
    (re.compile(r"\[\d{1,3}\]"), ""),                                                        # chú thích [1] -> bỏ
    (re.compile(r"\bTCN\b"), "trước Công nguyên"), (re.compile(r"\bSCN\b"), "sau Công nguyên"),
    (re.compile(r"\btr\.\s?(?=\d)"), "trang "),                                               # tr. 45
    (re.compile(r"\bTX\.?\s+(?=[A-ZĐ])"), "thị xã "),
    (re.compile(r"\bTP\.\s+(?=[A-ZĐ])"), "thành phố "),                                       # "TP. Hà Nội" (dấu chấm thành ngắt câu)
    (re.compile(r"\s?‰"), " phần nghìn"),
    (re.compile(r"(\d)\s*~\s*(?=\d)"), r"\1 đến "),                                           # 10~15%
    (re.compile(r"\b(tăng|giảm|lên|xuống)\s+[+]\s?(?=\d)", re.I), r"\1 "),                   # tăng +5% -> tăng 5%
    (re.compile(r"\b(tăng|giảm)\s+[-−]\s?(?=\d)", re.I), r"\1 "),                            # giảm -3% -> giảm 3%
    (re.compile(r"(?<![\w.])[vV](\d+(?:\.\d+)+)\b"), lambda m: "vê " + " chấm ".join(m.group(1).split("."))),   # v2.0
    (re.compile(r"\b([A-Z]{2,5}) (\d{3,4})\b(?![.,]\d)"), _model),
    (re.compile(r"\$\s?(" + _NUM + r")\s?(K|M|B)\b"), lambda m: f"{m.group(1)} {_MUL[m.group(2)]} đô la"),   # $1M
    (re.compile(r"\bT([2-7])(?=\s*[,\s]\s*\d{1,2}/\d{1,2}|\s+(?:đến|tới|và|-|–))"), lambda m: _WD[m.group(1)]),
    (re.compile(r"\b(thứ (?:hai|ba|tư|năm|sáu|bảy)|chủ nhật)\s*,\s*(\d{1,2})/(\d{1,2})(?![/\d])", re.I), r"\1, ngày \2/\3"),
    (re.compile(r"\b(\d{1,2})[hH]00\b"), r"\1 giờ"),                                          # 17h00 -> 17 giờ
    (re.compile(r"\bhashtag\s+#(?=\w)", re.I), "hashtag "),
    (re.compile(r"\b(tỷ số|tỉ số|thắng|thua|hòa|hoà)([^.,;!?\d]{0,20}?)(\d{1,2})\s*:\s*(\d{1,2})\b", re.I), r"\1\2\3 \4"),   # thắng 3:1
    (_CHEM_RE, _chem),
    # Tây Nguyên place names: sea-g2p sent Kon/Pleiku/Ea to English, Krông -> "ca rông"
    (re.compile(r"\bKon\s+(Tum|Plông|Rẫy)\b"), r"Con \1"),
    (re.compile(r"\bPlei\s?ku\b", re.I), "Plây Cu"),
    (re.compile(r"\bKrông\b"), "Cờ Rông"),
    (re.compile(r"\bEa\s+(?=[A-ZĐ])"), "Ê A "),
]


# ---- math mode (14/12): sentences with formulas. Runs first; skips the everyday "3x -> ba lần" / "hơn 1/2 -> nửa".
_MATH_SIG = re.compile(r"\b[Pp]hân số\b|\b[a-zA-Z]'\(|[=≥≤≠√∑∫^⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]|\b[a-zA-Z]\([a-zA-Z0-9]\)|[a-zA-Z]\s*[+×÷*/]\s*[a-zA-Z0-9]|\d\s*[+×÷*]\s*\d")
_SUB = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")
_SUP = {"⁰": "0", "¹": "1", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9"}
_FUNC = r"(?:sin|cos|tan|tg|cot|cotg|ln|lg|exp)"

MATH_RULES = [
    (re.compile(r"\blog[_ ]?([₀-₉]+|_?\d+|_?[a-z])\s*\(?\s*([\w.,]+)\s*\)?"),               # log₂8 -> lô ga cơ số 2 của 8
     lambda m: f"lô ga cơ số {m.group(1).translate(_SUB).lstrip('_')} của {m.group(2)}"),
    (re.compile(r"\blog\b"), "lô ga"), (re.compile(r"\bln\b"), "lô ga nê pe"),
    (re.compile(r"([a-zA-Z])([₀-₉]+)"), lambda m: f"{m.group(1)} {m.group(2).translate(_SUB)}"),   # x₁ -> x 1
    (re.compile(r"[⁰¹⁴-⁹]+"), lambda m: "^" + "".join(_SUP[c] for c in m.group(0))),
    (re.compile(r"(?<![\w])([a-zA-Z])'\(([a-zA-Z0-9])\)"), r"\1 phẩy của \2"),               # f'(x)
    (re.compile(r"(?<![\w])([a-zA-Z])\(([a-zA-Z0-9])\)"), r"\1 của \2"),
    (re.compile(r"\b(" + _FUNC + r")\s*\(([^()]{1,12})\)"), r"\1 \2"),                        # cos(60°) -> cos 60°                    # f(x) -> f của x
    (re.compile(r"\b(" + _FUNC + r")\s*(?=[\w(])"), r"\1 "),
    (re.compile(r"(?<![\w.,])(\d+)([a-zA-Z])(?![a-zA-Z])"), r"\1 \2"),                       # 2x -> 2 x (hệ số)
    (re.compile(r"(?<=[\w)²³])\s+[-−–]\s+(?=[\w(√])"), " trừ "),                              # a - b, x² - 3
    (re.compile(r"(?<=[=(+×÷,])\s*[-−]\s*(?=[\w√])"), " âm "),                               # = -3
    (re.compile(r"\.\.\.|…"), " ba chấm "),
    (re.compile(r"√\s*\(?([\w.,]+)\)?"), r"căn bậc hai của \1"),                          # √16 -> căn bậc hai của 16
    (re.compile(r"(?<![\w/])(\d{1,3})/(\d{1,3})(?![/\d])"), r"\1 phần \2"),                  # 3/4 -> 3 phần 4
    (re.compile(r"\)\s*\("), ") nhân ("),
]


def is_math(text: str) -> bool:
    return bool(_MATH_SIG.search(text))


def pre_rules_vi(text: str) -> str:
    for rx, rep in RULES_SET60:
        text = rx.sub(rep, text)
    rules = RULES
    if is_math(text):
        for rx, rep in MATH_RULES:
            text = rx.sub(rep, text)
        rules = [r for r in RULES if r is not _R_HALF and r is not _R_TIMES and r is not _R_SCORE]
    for rx, rep in rules:
        text = rx.sub(rep, text)
    return re.sub(r"[ \t]+", " ", text)
