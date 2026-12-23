const KANA = /[\u3040-\u30ff]/;
const HAN = /[\u4e00-\u9fff]/;
const HINDI = /[\u0900-\u097f]/;

/** Mã các thứ tiếng có chữ viết riêng trong văn bản mà mô hình chưa đọc được. Khớp cách
 *  nhận tiếng của apps/bambu_text/languages.py: có kana thì chữ Hán là của tiếng Nhật. */
export function unreadableScripts(text: string, readable: string[]): string[] {
  const missing: string[] = [];
  if (KANA.test(text)) {
    if (!readable.includes("ja")) {
      missing.push("ja");
    }
  } else if (HAN.test(text) && !readable.includes("zh")) {
    missing.push("zh");
  }
  if (HINDI.test(text) && !readable.includes("hi")) {
    missing.push("hi");
  }
  return missing;
}
