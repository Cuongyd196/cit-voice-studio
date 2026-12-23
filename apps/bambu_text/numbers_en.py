"""Số trong văn bản tiếng Anh -> chữ. sea-g2p chỉ đọc số bằng tiếng Việt; bản gốc dùng num2words
(LGPL), ở đây viết lại phần cần dùng, cho cùng kết quả với số đếm, số thứ tự và số thập phân."""

from __future__ import annotations

import re

_ONES = ("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
         "fifteen sixteen seventeen eighteen nineteen").split()
_TENS = "x x twenty thirty forty fifty sixty seventy eighty ninety".split()
_SCALES = ((10 ** 12, "trillion"), (10 ** 9, "billion"), (10 ** 6, "million"), (1000, "thousand"))
_ORDINALS = {"one": "first", "two": "second", "three": "third", "five": "fifth", "eight": "eighth",
             "nine": "ninth", "twelve": "twelfth"}
_CURRENCIES = {"$": "dollars", "€": "euros", "£": "pounds"}
_NUMBER = r"\d+(?:,\d{3})*(?:\.\d+)?"


def cardinal(n: int) -> str:
    if n >= 10 ** 15:       # dài quá thì đọc từng chữ số
        return " ".join(_ONES[int(d)] for d in str(n))
    if n < 20:
        return _ONES[n]
    if n < 100:
        return _TENS[n // 10] + (f"-{_ONES[n % 10]}" if n % 10 else "")
    if n < 1000:
        return f"{_ONES[n // 100]} hundred" + (f" and {cardinal(n % 100)}" if n % 100 else "")
    value, name = next(s for s in _SCALES if n >= s[0])
    rest = n % value
    if not rest:
        return f"{cardinal(n // value)} {name}"
    return f"{cardinal(n // value)} {name}{' and' if rest < 100 else ','} {cardinal(rest)}"


def ordinal(n: int) -> str:
    head, sep, last = re.fullmatch(r"(?:(.*)([ -]))?([a-z]+)", cardinal(n)).groups()
    last = _ORDINALS.get(last) or (last[:-1] + "ieth" if last.endswith("y") else last + "th")
    return f"{head or ''}{sep or ''}{last}"


def _number(m) -> str:
    whole, _, decimals = m.group().replace(",", "").partition(".")
    decimals = decimals.rstrip("0")
    return cardinal(int(whole)) + (
        " point " + " ".join(_ONES[int(d)] for d in decimals) if decimals else "")


def normalize_en(text: str) -> str:
    text = re.sub(rf"([$€£])\s?({_NUMBER})", lambda m: f"{m[2]} {_CURRENCIES[m[1]]}", text)
    text = re.sub(r"\b(\d+)(?:st|nd|rd|th)\b", lambda m: ordinal(int(m[1])), text)
    text = re.sub(_NUMBER, _number, text)
    text = text.replace("&", " and ").replace("%", " percent")
    return re.sub(r"\s+", " ", text).strip()
