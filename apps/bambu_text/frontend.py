# Viết gọn lại từ Biubiu82/bambu-breeze (Apache-2.0, xem LICENSE cùng thư mục): language.py,
# tokenizer.py, encode.py và may_kokoro/tokens.py. Chỉ giữ phần tiếng Việt, gộp hai bảng ký hiệu
# thành một và bỏ các mảng trung gian. Mã âm ra phải trùng với bản gốc, vì mô hình được huấn
# luyện với đúng cách tách này (tests/test_bambu.py giữ vài câu mẫu lấy từ bản gốc).
"""Chữ -> chuẩn hoá -> IPA từng từ (sea-g2p) -> mã âm trong bảng 178 dòng của Kokoro."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from typing import List, Optional, Tuple

from vieneu_utils.phonemize_text import _expand_dong_chi

from .vi_rules import pre_rules_vi
from .vi_syllable import valid_syllable

_SPACE = 16
_PUNCT_ROWS = {
    ",": 3, ".": 4, "!": 5, "?": 6, ";": 1, ":": 2, "…": 10, "—": 9, "–": 9, "-": 9, "(": 12,
    ")": 13, '"': 11, "“": 11, "”": 11, "'": 11, "‘": 11, "’": 11,
}
_PHONE_ROWS = {
    "m": 55, "o": 57, "t̪": 7, "k": 53, "əː": 8, "n": 56, "b": 44, "aː": 26, "w": 65, "ɗ": 79,
    "s": 61, "a": 43, "j": 52, "ɹ": 123, "t": 62, "ə": 83, "ɪ": 102, "z": 68, "ɔ": 76, "l": 54,
    "e-": 27, "ɲ": 114, "tʃ": 133, "yə": 28, "ɛ": 86, "i": 51, "h": 50, "ŋ": 112, "f": 48, "e": 47,
    "uə": 29, "u": 63, "c": 45, "x": 66, "y": 67, "iɛ": 30, "v": 64, "p": 58, "uː": 32, "ɣ": 139,
    "æ": 72, "ɾ": 125, "ʊ": 135, "dʒ": 82, "ɑː": 34, "oʊ": 31, "ɐ": 70, "θ": 119, "eɪ": 24,
    "ɚ": 85, "d": 46, "ə1": 37, "aɪ": 25, "ʃ": 131, "ɡ": 92, "ɜː": 38, "aʊ": 39, "ᵻ": 177,
    "ɔɪ": 41, "iː": 40, "ɔː": 49, "ʌ": 138, "ɪə": 73, "ð": 81, "e1": 74, "ʔ": 148, "n̩": 84,
    "ʒ": 147, "r": 60, "ʐ": 88, "iɛ1": 89, "ç": 78, "ɑ̃": 91, "ɜ": 87, "əʊ": 33, "ɕ": 77, "ɤ": 140,
    "ɥ": 99, "ɯ": 110, "ɴ": 115, "ɸ": 118, "ɹ̩": 101, "ɻ": 126, "ɻ̩": 101, "ʂ": 130, "ʈʂ": 23,
}
# Thanh điệu là một mã đứng ngay sau nguyên âm cuối của tiếng: ngang, huyền, sắc, hỏi, ngã, nặng,
# rồi sắc và nặng của tiếng có âm cuối tắc (-p -t -c -ch).
_TONE_ROWS = {1: 144, 2: 145, 3: 146, 4: 149, 5: 150, 6: 151, 7: 152, 8: 153}
_STRESS_ROWS = {"ˈ": 156, "ˌ": 157}

_WORD_RE = re.compile(r"[^\W_]+(?:['’][^\W_]+)*|[,.!?;:…—–()\"“”‘’-]")
_EN_TAG_RE = re.compile(r"(</?en>)")
_VI_ONSETS = "ngh|ng|nh|ch|tr|th|ph|kh|gh|gi|qu|[bcdghklmnpqrstvx]"
_VI_ASCII_SYLLABLE = re.compile(
    rf"^(?:{_VI_ONSETS})?(?:[aeiouy]{{1,3}})(?:ng|nh|ch|[cmnpt]|[iyuo])?$")
_VI_DIACRITICS = re.compile(
    r"[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]", re.IGNORECASE)
# Âm chỉ phần tiếng Anh của sea-g2p mới sinh ra.
_EN_ONLY = ("aɪ", "aʊ", "oʊ", "eɪ", "ɔɪ", "ɚ", "ᵻ", "ɾ", "æ", "ʌ", "θ", "ð", "ʒ", "dʒ",
            "ɪ", "ʊ", "ɑː", "ɔː", "iː", "uː", "ɜː", "ɐ", "ɡ")
# Tiếng Việt hợp lệ nhưng trong văn bản thường là chữ tiếng Anh: đứng cạnh từ tiếng Anh thì giữ.
_EN_GUARDED = frozenset({"the", "by", "buy", "my", "sun", "bin", "to", "pay"})
_VI_ANCHOR = "ở"            # từ sea-g2p luôn đọc kiểu Việt, đặt trước để nó đọc từ sau theo
_TONE_MARKS = re.compile(r"[2456]|ɜ(?!ː)")
_FANSIPAN_RE = re.compile(r"(?<!\w)(?:fansipan|fanxipan|phanxipan|phan-xi-păng)(?!\w)", re.IGNORECASE)

_MULTI = ("tʃ", "dʒ", "t̪", "e-", "iɛ", "uə", "yə", "ɨə",
          "eɪ", "aɪ", "aʊ", "oʊ", "ɔɪ", "əʊ", "eə", "ɪə", "ʊə")
_TONE_DIGITS = {"2": 2, "4": 4, "5": 5, "6": 6}
_SAC = 3
_CHECKED = {_SAC: 7, 6: 8}
_STOP_CODAS = {"p", "t", "t̪", "c", "k"}
_VOWELS = frozenset("aeiouyɑɐɒæɛɜəɚɪʊʌɔɨɯøœɤᵻ")

_VI_LETTERS = {unicodedata.normalize("NFC", v + t) for v in "aăâeêioôơuưy"
               for t in ("", "\u0300", "\u0301", "\u0303", "\u0309", "\u0323")} | {"đ"}
_FOLD = str.maketrans({"ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "ß": "ss", "ł": "l", "Ł": "L",
                       "œ": "oe", "Œ": "OE", "đ": "d", "Đ": "D"})


@dataclass
class Word:
    text: str
    phonemes: str   # rỗng nếu là dấu câu
    lang: str       # "vi" | "en" | "punct"


@lru_cache(maxsize=1)
def _g2p():
    from sea_g2p import G2P
    return G2P("vi")


@lru_cache(maxsize=1)
def _normalizer():
    from sea_g2p import Normalizer
    return Normalizer(lang="vi")


def normalize(text: str) -> str:
    text = pre_rules_vi(_expand_dong_chi(text))
    text = _FANSIPAN_RE.sub(
        lambda m: "Phan Xi Păng" if m.group()[0].isupper() else "phan xi păng", text)
    return _normalizer().normalize(text)


# --- từng từ ---------------------------------------------------------------------
def _word_lang(word: str, phonemes: str) -> str:
    low = word.lower()
    if _VI_DIACRITICS.search(low):
        return "vi"
    if any(u in phonemes for u in _EN_ONLY):
        return "en"
    return "vi" if _VI_ASCII_SYLLABLE.match(low) else "en"


@lru_cache(maxsize=8192)
def _vi_reading(token: str) -> Optional[str]:
    """Cách đọc kiểu Việt của một tiếng không dấu ("sang", "bay"); None nếu không có."""
    if token.startswith("p") and not token.startswith("ph"):   # sea-g2p không có âm đầu p-
        ph = _vi_reading("b" + token[1:])
        return "p" + ph[1:] if ph and ph.startswith("b") else None
    out = _g2p().convert(f"{_VI_ANCHOR} {token}").split()
    if len(out) != 2 or out[0] != _g2p().convert(_VI_ANCHOR).strip():
        return None
    ph = _TONE_MARKS.sub("", out[1])
    return None if any(u in ph for u in _EN_ONLY) else ph


def _reads_as_vietnamese(words: List[Word], spans: List[bool], i: int) -> bool:
    """sea-g2p đọc "bay", "sang" đứng riêng theo tiếng Anh; trong câu tiếng Việt thì sai."""
    t = words[i].text
    if (words[i].lang != "en" or spans[i] or not (t.isascii() and t.isalpha())
            or not valid_syllable(t.lower())):
        return False
    if len(t) > 1 and t.lower() not in _EN_GUARDED:
        return True
    return not any(
        w.lang != "punct" and (span or (w.lang == "en" and not valid_syllable(w.text.lower())))
        for w, span in ((words[j], spans[j]) for j in (i - 1, i + 1) if 0 <= j < len(words)))


def _words(text: str) -> List[Word]:
    tokens: List[Tuple[str, bool]] = []     # (từ, nằm trong <en>...</en>)
    inside = False
    for part in _EN_TAG_RE.split(normalize(text)):
        if part in ("<en>", "</en>"):
            inside = part == "<en>"
        else:
            tokens += [(t, inside) for t in _WORD_RE.findall(part)]
    spoken = [t for t, _ in tokens if t not in _PUNCT_ROWS]
    phones = iter(_g2p().convert(spoken) if spoken else [])
    words, spans = [], [span for _, span in tokens]
    for t, _ in tokens:
        if t in _PUNCT_ROWS:
            words.append(Word(t, "", "punct"))
        else:
            ph = next(phones).strip()
            words.append(Word(t, ph, _word_lang(t, ph)))
    out = []
    for i, w in enumerate(words):
        ph = _vi_reading(w.text.lower()) if _reads_as_vietnamese(words, spans, i) else None
        out.append(Word(w.text, ph, "vi") if ph else w)
    return out


# --- IPA -> mã âm ------------------------------------------------------------------
def _units(syllable: str) -> List[str]:
    """Tách IPA của một tiếng thành từng âm; dấu trọng âm và số chỉ thanh đứng riêng."""
    s, i, out = unicodedata.normalize("NFC", syllable), 0, []
    while i < len(s):
        if s[i] in _STRESS_ROWS or s[i] in _TONE_DIGITS:
            out.append(s[i])
            i += 1
            continue
        unit = next((m for m in _MULTI if s.startswith(m, i)), s[i])
        i += len(unit)
        while i < len(s) and (unicodedata.category(s[i]) == "Mn" or s[i] in "ː1"):
            unit += s[i]
            i += 1
        out.append(unit)
    return out


def _has_vowel(unit: str) -> bool:
    return unicodedata.normalize("NFD", unit)[0] in _VOWELS or "\u0329" in unit


def _vi_rows(phonemes: str, unknown: List[str]) -> List[int]:
    phones: List[Tuple[str, int]] = []      # (âm, thanh của tiếng chứa nó)
    for syllable in phonemes.split():
        tone, units = 1, []
        for u in _units(syllable):
            if u in _TONE_DIGITS:
                tone = _TONE_DIGITS[u]
            elif u == "ɜ":                  # sea-g2p ghi thanh sắc bằng "ɜ"
                tone = _SAC
            elif u not in _STRESS_ROWS:
                units.append(u)
        if units and units[-1] in _STOP_CODAS:
            tone = _CHECKED.get(tone, tone)
        phones += [(u, tone) for u in units]
    unknown += [u for u, _ in phones if u not in _PHONE_ROWS]
    phones = [(u, t) for u, t in phones if u in _PHONE_ROWS]
    last = max((k for k, (u, _) in enumerate(phones) if _has_vowel(u)), default=-1)
    rows = []
    for k, (u, tone) in enumerate(phones):
        rows.append(_PHONE_ROWS[u])
        if k == last:
            rows.append(_TONE_ROWS[tone])
    return rows


def _en_rows(phonemes: str, unknown: List[str]) -> List[int]:
    rows = []
    for syllable in phonemes.split():
        stress = None
        for u in _units(syllable):
            if u in _STRESS_ROWS:
                stress = _STRESS_ROWS[u]
            elif u in _TONE_DIGITS:
                continue
            else:
                stressed = stress is not None and u[0] in _VOWELS
                if u not in _PHONE_ROWS:
                    unknown.append(u)
                else:
                    rows += [stress, _PHONE_ROWS[u]] if stressed else [_PHONE_ROWS[u]]
                if stressed:
                    stress = None
    return rows


def _rows(words: List[Word]) -> Tuple[List[int], List[str]]:
    rows: List[int] = []
    unknown: List[str] = []
    for w in words:
        if w.lang == "punct":
            if rows and rows[-1] == _SPACE:
                rows.pop()
            rows.append(_PUNCT_ROWS[w.text])
        else:
            rows += (_vi_rows if w.lang == "vi" else _en_rows)(w.phonemes, unknown)
        rows.append(_SPACE)
    while rows and rows[-1] == _SPACE:
        rows.pop()
    return rows, unknown


def _fold_foreign(text: str) -> str:
    """Từ có chữ cái ngoài bảng chữ Việt thì bỏ hết dấu ("Chişinău" -> "Chisinau")."""
    def plain(m):
        w = m.group()
        if all(c.isascii() or not c.isalpha() or c.lower() in _VI_LETTERS for c in w):
            return w
        return "".join(c for c in unicodedata.normalize("NFKD", w.translate(_FOLD))
                       if not unicodedata.combining(c))
    return re.sub(r"\w+", plain, unicodedata.normalize("NFC", text))


def encode(text: str) -> List[int]:
    """Mã âm của ``text``, không kèm mã 0 ở hai đầu. Rỗng nếu không có gì để đọc.

    Âm nào mô hình không có thì bỏ qua, để một chữ lạ không làm hỏng cả câu."""
    rows, unknown = _rows(_words(text))
    if unknown:
        rows, _ = _rows(_words(_fold_foreign(text)))
    return rows if any(r > _SPACE or r in (7, 8) for r in rows) else []
