# Chép nguyên văn từ Biubiu82/bambu-breeze (Apache-2.0, xem LICENSE cùng thư mục).
"""Vietnamese syllable validity: onset + rime + tone, as written (ported from
experiments/20261010-textsel/vifilter.py, the filter that built the 86k-sentence text selection).

valid_syllable("bay") -> True, ("internet") -> False, ("at") -> False (a -p/-t/-c/-ch rime needs sắc or nặng),
("cá") -> True. Input: one lower-case token, NFC.
"""
from __future__ import annotations

import re
import unicodedata

TONES = {"̀": "f", "́": "s", "̉": "r", "̃": "x", "̣": "j"}
_ONSET = re.compile(r"^(ngh|ng|nh|ch|tr|th|ph|kh|gh|gi|qu|[bcdđghklmnpqrstvx])?(.*)$")
_RIMES = frozenset("""a ai ao au ay am an ang anh ap at ac ach
ă ăm ăn ăng ăp ăt ăc  â âu ây âm ân âng âp ât âc
e eo em en eng ep et ec  ê êu êm ên ênh êp êt êch
i iu im in inh ip it ich ia iêu iêm iên iêng iêp iêt iêc
y yêu yêm yên yêng yêt
o oi om on ong op ot oc oa oai oao oay oam oan oang oanh oap oat oac oach oe oen oet oeo oă oăm oăn oăng oăc oăt oong ooc
ô ôi ôm ôn ông ôp ôt ôc  ơ ơi ơm ơn ơp ơt
u ui um un ung up ut uc ua uai uay uây uân uât uê uên uênh uêch uy uya uyên uyêt uynh uych uyt uyu uơ uô uôi uôm uôn uông uôc uôt
ư ưa ưi ưu ưng ưc ưt ưm ươ ươi ươm ươn ương ươp ươc ươt ươu""".split())
_STOP_CODA = ("c", "ch", "p", "t")


def split_tone(tok: str) -> tuple[str, str]:
    d = unicodedata.normalize("NFD", tok)
    tone, out = "", []
    for ch in d:
        if ch in TONES:
            tone = TONES[ch]
        else:
            out.append(ch)
    return unicodedata.normalize("NFC", "".join(out)), tone


def valid_syllable(tok: str) -> bool:
    """tok lower case NFC. True if it is a valid onset + rime + tone combination of Vietnamese."""
    base, tone = split_tone(tok)
    m = _ONSET.match(base)
    onset, rime = m.group(1) or "", m.group(2)
    cands = [(onset, rime)]
    if onset == "gi":                       # gì, gìn: onset g + rime i...
        cands.append(("g", "i" + rime))
    for on, ri in cands:
        if ri not in _RIMES:
            continue
        nxt = ri[0]
        front = nxt in "eêiy" or ri.startswith("iê") or ri.startswith("yê")
        if on in ("k", "gh", "ngh") and not (nxt in "eêi" or ri.startswith("iê")):
            continue
        if on in ("c", "g", "ng") and front and not (on == "g" and onset == "gi"):
            continue
        if on == "qu" and nxt in "uo":      # no "quu.." / "quo.."
            continue
        if any(ri.endswith(c) for c in _STOP_CODA) and ri[-1] in "cpt" or ri.endswith("ch"):
            if tone not in ("s", "j"):
                continue
        return True
    return False
