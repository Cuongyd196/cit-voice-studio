// Đa ngôn ngữ kiểu gettext: câu tiếng Việt trong mã chính là khoá tra. Chưa có bản
// dịch thì hiện nguyên tiếng Việt. Thêm câu mới: bọc t("...") rồi thêm vào en.json
// (tests/i18n.test.mjs báo nếu thiếu). Câu do máy chủ trả về nằm ở en-server.json.
//
// Ngôn ngữ chốt một lần lúc nạp trang, nên t() dùng được cả ở hằng số cấp module;
// đổi ngôn ngữ thì nạp lại trang.
import en from "./en.json";
import enServer from "./en-server.json";

export type UiLanguage = "vi" | "en";

export const UI_LANGUAGES: { code: UiLanguage; name: string }[] = [
  { code: "vi", name: "Tiếng Việt" },
  { code: "en", name: "English" },
];

const STORAGE_KEY = "cit_voice_lang";
const PLACEHOLDER = /\{(\d+)\}/g;
const REGEX_SPECIAL = /[.*+?^$()|[\]\\]/g;

function isLanguage(value: unknown): value is UiLanguage {
  return value === "vi" || value === "en";
}

/** Ngôn ngữ đã chọn hoặc máy chủ đã nhớ; null khi mở app lần đầu. */
function rememberedLanguage(): UiLanguage | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLanguage(saved)) {
      return saved;
    }
  } catch {
    // Trình duyệt chặn localStorage: dùng giá trị của máy chủ.
  }
  // Máy chủ gắn vào thẻ <html> (apps/web_stream.py), vì app desktop xoá localStorage.
  const fromServer = document.documentElement.dataset.uiLang;
  return isLanguage(fromServer) ? fromServer : null;
}

function detectLanguage(): UiLanguage {
  // Nhiều người Việt dùng Windows tiếng Anh, nên xét cả danh sách và múi giờ.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const vietnamese =
    zone === "Asia/Ho_Chi_Minh" ||
    zone === "Asia/Saigon" ||
    navigator.languages.some((l) => l.toLowerCase().startsWith("vi"));
  return vietnamese ? "vi" : "en";
}

const remembered =
  typeof document === "undefined" ? "vi" : rememberedLanguage();
/** true khi chưa có ngôn ngữ nào được lưu: giao diện lưu lại kết quả tự nhận. */
export const isFirstLanguageRun = remembered === null;
export const uiLanguage: UiLanguage = remembered ?? detectLanguage();
/** Cho toLocaleString: dấu thập phân, ngày giờ. */
export const uiLocale = uiLanguage === "vi" ? "vi-VN" : "en-US";

if (typeof document !== "undefined") {
  document.documentElement.lang = uiLanguage;
}

const ui = en as Record<string, string>;
const server = enServer as Record<string, string>;

const fill = (text: string, args: unknown[]) =>
  text.replace(PLACEHOLDER, (whole, index) =>
    Number(index) < args.length ? String(args[Number(index)]) : whole
  );

/** Dịch một câu giao diện; {0}, {1}… thay bằng tham số. */
export function t(vi: string, ...args: unknown[]): string {
  return fill(uiLanguage === "vi" ? vi : (ui[vi] ?? vi), args);
}

// Câu máy chủ có phần thay đổi ("Không nạp được mô hình: …"): đổi thành biểu thức
// chính quy. Câu nhiều chữ cố định hơn được thử trước.
const patterns =
  uiLanguage === "vi"
    ? []
    : Object.entries(server)
        .filter(([vi]) => vi.includes("{0}"))
        .sort(
          ([a], [b]) =>
            b.replace(PLACEHOLDER, "").length -
            a.replace(PLACEHOLDER, "").length
        )
        .map(([vi, text]) => ({
          regex: new RegExp(
            `^${vi.replace(REGEX_SPECIAL, "\\$&").replace(PLACEHOLDER, "([\\s\\S]+?)")}$`
          ),
          text,
        }));

/** Dịch câu do máy chủ trả về (tiếng Việt); không nhận ra thì giữ nguyên. */
export function tServer(text: string): string {
  if (uiLanguage === "vi") {
    return text;
  }
  const exact = server[text] ?? ui[text];
  if (exact !== undefined) {
    return exact;
  }
  for (const pattern of patterns) {
    const match = text.match(pattern.regex);
    if (match) {
      return fill(pattern.text, match.slice(1).map(tServer));
    }
  }
  return text;
}

// Chỉ dịch các trường hiển thị; nội dung của người dùng (văn bản, tên giọng, id) để nguyên.
const SERVER_TEXT_FIELDS = new Set([
  "description",
  "detail",
  "error",
  "message",
  "name",
  "note",
  "rights_statement",
  "unavailable_reason",
]);

/** Dịch các trường hiển thị trong JSON máy chủ trả về. */
export function localize<T>(data: T): T {
  if (uiLanguage === "vi" || data === null || typeof data !== "object") {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map(localize) as T;
  }
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [
      key,
      typeof value === "string" && SERVER_TEXT_FIELDS.has(key)
        ? tServer(value)
        : localize(value),
    ])
  ) as T;
}

/** Ghi nhớ rồi nạp lại trang; `save` lưu xuống đĩa qua máy chủ. */
export async function changeLanguage(
  language: UiLanguage,
  save: () => Promise<unknown>
): Promise<void> {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Không lưu được thì vẫn còn bản ở máy chủ.
  }
  await save().catch(() => undefined);
  window.location.reload();
}
