import { Globe } from "lucide-react";
import type React from "react";
import { useId } from "react";
import {
  changeLanguage,
  t,
  UI_LANGUAGES,
  type UiLanguage,
  uiLanguage,
} from "@/i18n";
import { saveUiPrefs } from "../api";

/** Ô chọn ngôn ngữ giao diện (Cài đặt và màn hình điều khoản lần đầu). Đổi là nạp
 *  lại trang, nên hỏi trước nếu người dùng có thể đang soạn dở. */
export const LanguagePicker: React.FC<{
  apiUrl: string;
  /** Màn hình lần đầu mở app: chỉ hiện ô chọn, không hỏi lại. */
  compact?: boolean;
  /** Nút nhỏ trên thanh đầu trang: quả địa cầu và mã ngôn ngữ. */
  header?: boolean;
}> = ({ apiUrl, compact = false, header = false }) => {
  const id = useId();
  const handleChange = (language: UiLanguage) => {
    if (
      !(
        compact ||
        // biome-ignore lint/suspicious/noAlert: hộp xác nhận đơn giản, như các tab khác
        window.confirm(
          t(
            "Đổi ngôn ngữ sẽ tải lại giao diện. Văn bản đang soạn chưa tạo giọng sẽ bị xoá. Tiếp tục?"
          )
        )
      )
    ) {
      return;
    }
    changeLanguage(language, () => saveUiPrefs(apiUrl, { language }));
  };
  const select = (
    <select
      aria-label={compact || header ? t("Ngôn ngữ giao diện") : undefined}
      className={
        header
          ? "absolute inset-0 w-full cursor-pointer bg-background text-foreground opacity-0"
          : `rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-brand-500 ${compact ? "" : "mt-2 w-full"}`
      }
      id={id}
      onChange={(event) => handleChange(event.target.value as UiLanguage)}
      value={uiLanguage}
    >
      {UI_LANGUAGES.map((language) => (
        <option key={language.code} value={language.code}>
          {language.name}
        </option>
      ))}
    </select>
  );
  if (header) {
    // Ô chọn trong suốt phủ lên nút, nên vẫn dùng danh sách và bàn phím của hệ thống.
    return (
      <span
        className="studio-icon-button studio-language"
        title={t("Ngôn ngữ giao diện")}
      >
        <Globe size={16} />
        <span className="font-semibold text-xs">
          {uiLanguage.toUpperCase()}
        </span>
        {select}
      </span>
    );
  }
  if (compact) {
    return select;
  }
  return (
    <>
      <label className="settings-card-title" htmlFor={id}>
        {t("Ngôn ngữ giao diện")}
      </label>
      <p className="settings-help">
        {t(
          "Chỉ đổi chữ trên giao diện. Ngôn ngữ giọng đọc do mô hình và giọng bạn chọn."
        )}
      </p>
      {select}
    </>
  );
};
