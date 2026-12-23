"""sea-g2p 0.13: "đ/c" đọc đúng "đồng chí"/"địa chỉ", bỏ ký hiệu Markdown, dấu trừ dài."""
import pytest

from vieneu_utils.phonemize_text import _expand_dong_chi, _get_normalizer, phonemize_text


@pytest.mark.parametrize("text, expected", [
    ("Đ/c Nam phát biểu.", "Đồng chí Nam phát biểu."),
    ("Mời đ/c Nguyễn Văn A lên bục.", "Mời đồng chí Nguyễn Văn A lên bục."),
    ("Kính thưa các đ/c!", "Kính thưa các đồng chí!"),
    ("Hai đ/c đã đến.", "Hai đồng chí đã đến."),
    ("đ/c Bí thư chủ trì.", "đồng chí Bí thư chủ trì."),
    ("đ/c giám đốc và đ/c Lan.", "đồng chí giám đốc và đồng chí Lan."),
])
def test_dong_chi(text, expected):
    assert _expand_dong_chi(text) == expected


@pytest.mark.parametrize("text", [
    "Đ/c: 12 Lê Lợi.", "Gửi về đ/c 12 Lê Lợi.", "đ/c Số 5 Trần Phú", "đ/c TP.HCM",
    "Gửi hàng về đ/c Lê Lợi, quận 1.", "Tại đ/c Nguyễn Huệ.", "đ/c Phường 7", "Ghi rõ đ/c.",
    "đ/cương", "a/đ/c/b Nam", "không có gì",
])
def test_dia_chi_giu_nguyen_cho_sea_g2p(text):
    assert _expand_dong_chi(text) == text


@pytest.mark.parametrize("text, expected", [
    ("Đ/c Nam phát biểu hôm nay.", "đồng chí nam phát biểu hôm nay."),
    ("Gửi về đ/c 12 Lê Lợi.", "gửi về địa chỉ mười hai lê lợi."),
    ("**Quan trọng**: đọc kỹ file này.", "quan trọng, đọc kỹ file này."),
    ("Lỗ \u22123,5% so với quý trước.", "lỗ âm ba phẩy năm phần trăm so với quý trước."),
])
def test_chuan_hoa(text, expected):
    assert _get_normalizer().normalize(text) == expected
    assert _get_normalizer().normalize_batch([text]) == [expected]


def test_am_doc_cung_ra_dong_chi():
    assert phonemize_text("Đ/c Nam phát biểu hôm nay.") == phonemize_text("Đồng chí Nam phát biểu hôm nay.")


def test_van_ban_dai_khong_cham():
    import time

    text = "Đ/c Nam, các đ/c và đ/c 5 Lê Lợi. " * 3000
    start = time.perf_counter()
    out = _expand_dong_chi(text)
    assert time.perf_counter() - start < 5
    assert out == "Đồng chí Nam, các đồng chí và đ/c 5 Lê Lợi. " * 3000
