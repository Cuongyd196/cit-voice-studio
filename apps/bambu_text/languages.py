# Viết gọn lại từ Biubiu82/bambu-breeze (Apache-2.0, xem LICENSE cùng thư mục): text/cjk.py và
# text_tools.py. Mã âm ra phải trùng với bản gốc (tests/test_bambu.py giữ câu mẫu của bản gốc).
"""Chín thứ tiếng của Bambu Breeze: chọn cách tách âm theo tiếng và theo chữ viết.

Tiếng Việt và tiếng Anh dùng `sea-g2p` có sẵn trong app. Bảy tiếng còn lại cần thư viện mà
`apps/kokoro_installer.py` cài khi người dùng bấm thêm, nên chỉ import bên trong hàm:
  * es, fr, it, pt, hi: espeak-ng (chung bộ cơ bản với Kokoro).
  * zh: jieba + pypinyin, luật biến điệu lấy từ `misaki`.
  * ja: pyopenjtalk.
Chữ Trung, Nhật, Hindi nằm giữa câu tiếng khác thì đọc bằng đúng tiếng của nó.
"""

from __future__ import annotations

import logging
import re
import sys
import threading
from functools import lru_cache
from typing import Collection, List, Optional, Tuple

from . import frontend as fe
from .numbers_en import normalize_en
from .vi_syllable import valid_syllable

NAMES = {
    "vi": "Tiếng Việt", "en": "Tiếng Anh", "zh": "Tiếng Trung", "ja": "Tiếng Nhật",
    "es": "Tiếng Tây Ban Nha", "fr": "Tiếng Pháp", "it": "Tiếng Ý",
    "pt": "Tiếng Bồ Đào Nha", "hi": "Tiếng Hindi",
}
BUILT_IN = frozenset({"vi", "en"})

_KANA = "\u3040-\u30ff"
_CJK = rf"{_KANA}\u4e00-\u9fff"
_CJK_PUNCT = "，、。．！？；：…—（）“”「」『』《》"
_KANA_RE = re.compile(f"[{_KANA}]")
_CJK_RE = re.compile(f"[{_CJK}]")
_HINDI_RE = re.compile(r"[\u0900-\u0963\u0966-\u097f]")
_LATIN_LETTER_RE = re.compile(r"[A-Za-zÀ-ɏḀ-ỿ]")
# Đoạn chữ Trung/Nhật hoặc Hindi trong câu chữ Latin, gồm cả số và dấu câu nằm giữa.
_CJK_RUN_RE = re.compile(rf"[{_CJK}](?:[{_CJK}{_CJK_PUNCT}\d]*[{_CJK}{_CJK_PUNCT}])?")
_FOREIGN_RE = re.compile(
    _CJK_RUN_RE.pattern + r"|(?P<hi>[\u0900-\u097f](?:[\u0900-\u097f\s]*[\u0900-\u097f])?)")
_LATIN_RE = re.compile(r"[A-Za-zÀ-ɏḀ-ỿ][A-Za-zÀ-ɏḀ-ỿ0-9'’\-]*"
                       r"(?:\s+[A-Za-zÀ-ɏḀ-ỿ][A-Za-zÀ-ɏḀ-ỿ0-9'’\-]*)*")
_LOCK = threading.Lock()        # jieba, MeCab và espeak không an toàn khi hai yêu cầu dùng cùng lúc


# --- chọn tiếng --------------------------------------------------------------------
def _script(text: str) -> Optional[str]:
    if _KANA_RE.search(text):
        return "ja"
    if _CJK_RE.search(text):
        return "zh"
    return "hi" if _HINDI_RE.search(text) else None


def _is_english(text: str) -> bool:
    words = [w for w in fe._WORD_RE.findall(text) if w not in fe._PUNCT_ROWS and not w.isdigit()]
    if len(words) < 4 or not text.isascii() and any(fe._VI_DIACRITICS.search(w) for w in words):
        return False
    return sum(not valid_syllable(w.lower()) for w in words) * 3 >= len(words)


def detect(text: str) -> str:
    """Tiếng của ``text``. Chữ Latin chỉ phân biệt Việt và Anh; tiếng khác người dùng phải chọn."""
    script = _script(text)
    foreign = len(_CJK_RE.findall(text)) + len(_HINDI_RE.findall(text))
    if script and foreign * 2 >= len(_LATIN_LETTER_RE.findall(text)):
        return script
    return "en" if _is_english(fe._EN_TAG_RE.sub(" ", text)) else "vi"


def _runs(text: str, lang: str) -> List[Tuple[str, str]]:
    """``[(đoạn, tiếng), ...]``: tách phần viết bằng chữ của tiếng khác ra đọc riêng."""
    script = _script(text)
    if lang in ("ja", "zh"):
        if script == "ja":
            lang = "ja"
        if lang == "ja":            # pyopenjtalk tự đọc chữ Latin theo kiểu Nhật
            return [(text, "ja")]
        pattern, other = _LATIN_RE, "en"
    else:
        pattern, other = _FOREIGN_RE, "ja" if script == "ja" else "zh"
        if lang == "hi":
            pattern = _CJK_RUN_RE
    out, start = [], 0
    for m in pattern.finditer(text):
        out += [(text[start:m.start()], lang),
                (m.group(), "hi" if m.groupdict().get("hi") else other)]
        start = m.end()
    out.append((text[start:], lang))
    return [(t, code) for t, code in out if t.strip()]


# --- từng tiếng --------------------------------------------------------------------
def _en(text: str) -> List[int]:
    tokens = fe._WORD_RE.findall(normalize_en(text))
    spoken = [t for t in tokens if t not in fe._PUNCT_ROWS]
    phones = iter(fe._g2p().convert(spoken) if spoken else [])
    words = []
    for t in tokens:
        if t in fe._PUNCT_ROWS:
            words.append(fe.Word(t, "", "punct"))
            continue
        # "bánh mì" trong câu tiếng Anh vẫn đọc đủ thanh.
        vi = fe._VI_DIACRITICS.search(t) and valid_syllable(t.lower())
        words.append(fe.Word(t, next(phones).strip(), "vi" if vi else "en"))
    return fe._rows(words)[0]


_ESPEAK = {"es": "es", "fr": "fr-fr", "it": "it", "pt": "pt-br", "hi": "hi"}
_ESPEAK_FIX = (("a^ɪ", "I"), ("a^ʊ", "W"), ("d^ʒ", "ʤ"), ("e^ɪ", "A"), ("t^ʃ", "ʧ"), ("ɔ^ɪ", "Y"),
               ("ə^l", "ᵊl"), ("o^ʊ", "O"), ("t^s", "ʦ"), ("d^z", "ʣ"), ("ʲ", "j"), ("ɚ", "əɹ"),
               ("^", ""), ("ɫ", "l"), ("ʱ", "ʰ"), ("ɦ", "h"))
# Bảng ký hiệu gốc của Kokoro: mỗi ký tự một mã.
_KOKORO_ROWS = {
    ";": 1, ":": 2, ",": 3, ".": 4, "!": 5, "?": 6, "—": 9, "…": 10, '"': 11, "(": 12, ")": 13,
    "“": 14, "”": 15, " ": 16, "\u0303": 17, "ʣ": 18, "ʥ": 19, "ʦ": 20, "ʨ": 21, "ᵝ": 22, "ꭧ": 23,
    "A": 24, "I": 25, "O": 31, "Q": 33, "S": 35, "T": 36, "W": 39, "Y": 41, "ᵊ": 42, "a": 43,
    "b": 44, "c": 45, "d": 46, "e": 47, "f": 48, "h": 50, "i": 51, "j": 52, "k": 53, "l": 54,
    "m": 55, "n": 56, "o": 57, "p": 58, "q": 59, "r": 60, "s": 61, "t": 62, "u": 63, "v": 64,
    "w": 65, "x": 66, "y": 67, "z": 68, "ɑ": 69, "ɐ": 70, "ɒ": 71, "æ": 72, "β": 75, "ɔ": 76,
    "ɕ": 77, "ç": 78, "ɖ": 80, "ð": 81, "ʤ": 82, "ə": 83, "ɚ": 85, "ɛ": 86, "ɜ": 87, "ɟ": 90,
    "ɡ": 92, "ɥ": 99, "ɨ": 101, "ɪ": 102, "ʝ": 103, "ɯ": 110, "ɰ": 111, "ŋ": 112, "ɳ": 113,
    "ɲ": 114, "ɴ": 115, "ø": 116, "ɸ": 118, "θ": 119, "œ": 120, "ɹ": 123, "ɾ": 125, "ɻ": 126,
    "ʁ": 128, "ɽ": 129, "ʂ": 130, "ʃ": 131, "ʈ": 132, "ʧ": 133, "ʊ": 135, "ʋ": 136, "ʌ": 138,
    "ɣ": 139, "ɤ": 140, "χ": 142, "ʎ": 143, "ʒ": 147, "ʔ": 148, "ˈ": 156, "ˌ": 157, "ː": 158,
    "ʰ": 162, "ʲ": 164, "↓": 169, "→": 171, "↗": 172, "↘": 173, "ᵻ": 177,
}


@lru_cache(maxsize=None)
def _espeak_backend(lang: str):
    import espeakng_loader
    from phonemizer.backend import EspeakBackend
    from phonemizer.backend.espeak.wrapper import EspeakWrapper

    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    return EspeakBackend(_ESPEAK[lang], preserve_punctuation=True, with_stress=True, tie="^",
                         language_switch="remove-flags")


def _espeak(text: str, lang: str) -> List[int]:
    with _LOCK:
        phones = _espeak_backend(lang).phonemize([text])[0]
    for a, b in _ESPEAK_FIX:
        phones = phones.replace(a, b)
    return [_KOKORO_ROWS[c] for c in phones if c in _KOKORO_ROWS]


_CJK_ROWS = {
    **fe._PHONE_ROWS, "ḁ": 93, "bʲ": 94, "cl": 148, "dʑ": 19, "dʲ": 95, "e̥": 96, "i̥": 97, "kʰ": 98,
    "kʲ": 100, "kʷ": 104, "mʲ": 105, "o̥": 106, "pʰ": 107, "pʲ": 108, "ts": 20, "tsʰ": 109,
    "tɕ": 21, "tɕʰ": 117, "tʰ": 121, "tʲ": 122, "ɡʲ": 124, "ɡʷ": 127, "ɯ̥": 134, "ɾʲ": 137,
    "ʈʂʰ": 141,
}
_CJK_PUNCT_ROWS = {
    "，": 3, "、": 3, "。": 4, "．": 4, "！": 5, "？": 6, "；": 1, "：": 2, "…": 10, "—": 9,
    "（": 12, "）": 13, **dict.fromkeys("“”「」『』《》\"", 11), ",": 3, ".": 4, "!": 5, "?": 6,
    ";": 1, ":": 2, "-": 9, "(": 12, ")": 13,
}


def _add_punct(rows: List[int], row: int) -> None:
    if rows and rows[-1] == fe._SPACE:
        rows.pop()
    rows += [row, fe._SPACE]


_ZH_INITIAL = {
    "b": "p", "p": "pʰ", "m": "m", "f": "f", "d": "t", "t": "tʰ", "n": "n", "l": "l", "g": "k",
    "k": "kʰ", "h": "x", "j": "tɕ", "q": "tɕʰ", "x": "ɕ", "zh": "ʈʂ", "ch": "ʈʂʰ", "sh": "ʂ",
    "r": "ʐ", "z": "ts", "c": "tsʰ", "s": "s", "": "",
}
_ZH_FINAL = {
    "a": "a", "o": "o", "e": "ɤ", "ie": "j e", "ai": "aɪ", "ei": "eɪ", "ao": "aʊ", "ou": "oʊ",
    "an": "a n", "en": "ə n", "ang": "a ŋ", "eng": "ə ŋ", "er": "ɚ", "i": "i", "u": "u", "v": "y",
    "ii": "ɹ̩", "iii": "ɻ̩", "ve": "ɥ e", "ia": "j a", "ian": "j ɛ n", "iang": "j a ŋ", "iao": "j aʊ",
    "in": "i n", "ing": "i ŋ", "iong": "j ʊ ŋ", "iou": "j oʊ", "ong": "ʊ ŋ", "ua": "w a",
    "uai": "w aɪ", "uan": "w a n", "uang": "w a ŋ", "uei": "w eɪ", "uen": "w ə n", "ueng": "w ə ŋ",
    "uo": "w o", "van": "ɥ ɛ n", "vn": "y n", "n": "n̩", "ng": "ŋ", "m": "m", "io": "j o",
}
_ZH_FINAL_RE = re.compile(r"([a-z]+?)(R?)([1-5])")
_ZH_TONES = {"1": 171, "2": 172, "3": 169, "4": 173}        # thanh nhẹ (5) không có mã


@lru_cache(maxsize=1)
def _zh_tools():
    import cn2an
    import jieba
    import jieba.posseg
    from misaki.zh_frontend import ZHFrontend

    jieba.setLogLevel(logging.WARNING)
    return cn2an, jieba.posseg, ZHFrontend()


def _zh_word(front, word: str, pos: str) -> List[int]:
    initials, finals = front._get_initials_finals(word)
    finals = front.tone_modifier.modified_tone(word, pos, finals)
    rows: List[int] = []
    for initial, final in zip(*front._merge_erhua(initials, finals, word, pos)):
        m = _ZH_FINAL_RE.fullmatch(final)
        if not m or m[1] not in _ZH_FINAL or initial not in _ZH_INITIAL:
            continue                # chữ hiếm không có cách đọc: bỏ qua, đừng làm hỏng cả câu
        units = [*_ZH_INITIAL[initial].split(), *_ZH_FINAL[m[1]].split(), *(["ɻ"] if m[2] else [])]
        vowels = [k for k, u in enumerate(units) if fe._has_vowel(u)]
        for k, unit in enumerate(units):
            rows.append(_CJK_ROWS[unit])
            if k == (vowels[-1] if vowels else len(units) - 1) and m[3] in _ZH_TONES:
                rows.append(_ZH_TONES[m[3]])
    return rows


def _zh(text: str) -> List[int]:
    rows: List[int] = []
    with _LOCK:
        cn2an, posseg, front = _zh_tools()
        try:
            text = cn2an.transform(text, "an2cn")
        except ValueError:
            pass                    # số viết lạ: để nguyên
        for word, pos in front.tone_modifier.pre_merge_for_modify(posseg.lcut(text)):
            han = "".join(c for c in word if "\u4e00" <= c <= "\u9fff")
            if han:
                rows += [*_zh_word(front, han, pos), fe._SPACE]
            else:
                for c in word:
                    if c in _CJK_PUNCT_ROWS:
                        _add_punct(rows, _CJK_PUNCT_ROWS[c])
    return rows


_JA_PHONES = {
    "a": "a", "i": "i", "u": "ɯ", "e": "e", "o": "o", "A": "ḁ", "I": "i̥", "U": "ɯ̥", "E": "e̥",
    "O": "o̥", "N": "ɴ", "cl": "cl", "k": "k", "g": "ɡ", "s": "s", "sh": "ɕ", "z": "z", "j": "dʑ",
    "t": "t", "ch": "tɕ", "ts": "ts", "d": "d", "n": "n", "h": "h", "f": "ɸ", "b": "b", "p": "p",
    "m": "m", "y": "j", "r": "ɾ", "w": "w", "v": "v", "ky": "kʲ", "gy": "ɡʲ", "ny": "ɲ", "hy": "ç",
    "by": "bʲ", "my": "mʲ", "py": "pʲ", "ry": "ɾʲ", "dy": "dʲ", "ty": "tʲ", "kw": "kʷ", "gw": "ɡʷ",
}
# Nhãn của OpenJTalk: âm, rồi cụm trọng âm thứ mấy trong nhóm hơi thứ mấy.
_JA_LABEL_RE = re.compile(r"[^-]*-([^+]+)\+.*?/F:\d+_\d+#[^@]*@(\d+)_\d+\|.*?/I:[^@]*@(\d+)\+")


def _pyopenjtalk():
    """`kokoro_engine` đặt một module rỗng cùng tên khi máy chưa có bản thật."""
    if not hasattr(sys.modules.get("pyopenjtalk"), "extract_fullcontext"):
        sys.modules.pop("pyopenjtalk", None)
    import pyopenjtalk
    return pyopenjtalk


def _ja(text: str) -> List[int]:
    with _LOCK:
        # Không dùng Sudachi: từ điển của nó nặng 193 MB mà hầu như không đổi cách đọc.
        labels = _pyopenjtalk().extract_fullcontext(text, use_sudachi_kanji_yomi=False)
    pauses = iter([_CJK_PUNCT_ROWS[c] for c in text
                   if _CJK_PUNCT_ROWS.get(c) in (3, 4, 5, 6, 10)])
    rows: List[int] = []
    phrase = None
    for label in labels:
        phone = label.split("-", 1)[1].split("+", 1)[0]
        if phone == "sil":
            continue
        if phone == "pau":
            row = next(pauses, 3)
            _add_punct(rows, 3 if row == 4 else row)
            phrase = None
            continue
        m = _JA_LABEL_RE.match(label)
        if not m or phone not in _JA_PHONES:
            continue
        if phrase not in (None, m.groups()[1:]):
            rows.append(fe._SPACE)
        phrase = m.groups()[1:]
        rows.append(_CJK_ROWS[_JA_PHONES[phone]])
    last = _CJK_PUNCT_ROWS.get(text.rstrip()[-1:])
    if last:
        _add_punct(rows, last)
    return rows


# --- cả câu ------------------------------------------------------------------------
def encode(text: str, lang: Optional[str] = None, available: Collection[str] = BUILT_IN) -> List[int]:
    """Mã âm của ``text``, không kèm mã 0 ở hai đầu. ``lang`` None = tự nhận.

    Phần viết bằng tiếng không có trong ``available`` thì bỏ qua."""
    rows: List[int] = []
    for part, code in _runs(text, lang or detect(text)):
        if code not in available:
            continue
        if code == "vi":
            new = fe.encode(part)
        elif code in _ESPEAK:
            new = _espeak(part, code)
        else:
            new = {"en": _en, "zh": _zh, "ja": _ja}[code](part)
        if new and rows and rows[-1] != fe._SPACE and new[0] != fe._SPACE:
            rows.append(fe._SPACE)
        rows += new
    while rows and rows[-1] == fe._SPACE:
        rows.pop()
    return rows if any(r > fe._SPACE or r in (7, 8) for r in rows) else []
