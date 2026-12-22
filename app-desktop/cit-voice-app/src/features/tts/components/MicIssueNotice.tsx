import { AlertTriangle, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { desktopApi } from "../desktop-files";

export interface MicIssue {
  /** Trang cài đặt giúp sửa lỗi này; null nếu không trang nào giúp được. */
  settings: "privacy" | "sound" | null;
  text: string;
}

/** Đổi lỗi của getUserMedia thành lời chỉ đúng chỗ cần sửa. */
export function micIssueFrom(err: unknown): MicIssue {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return {
      settings: "sound",
      text: t(
        "Máy không có micro nào đang hoạt động. Hãy cắm micro hoặc tai nghe có micro (hay bật lại trong cài đặt âm thanh), rồi bấm Thu âm."
      ),
    };
  }
  if (name === "NotAllowedError") {
    return {
      settings: "privacy",
      text: t(
        "Ứng dụng chưa được phép dùng micro. Bấm Thu âm để được hỏi lại. Nếu không thấy hỏi, hãy bật quyền micro trong cài đặt."
      ),
    };
  }
  if (name === "NotReadableError") {
    return {
      settings: "sound",
      text: t(
        "Micro đang bận hoặc bị lỗi. Hãy tắt ứng dụng khác đang dùng micro, hoặc chọn micro khác, rồi bấm Thu âm."
      ),
    };
  }
  return {
    settings: null,
    text: t(
      "Không mở được micro: {0}",
      err instanceof Error && err.message ? err.message : String(err)
    ),
  };
}

export function MicIssueNotice({ issue }: { issue: MicIssue }) {
  const [canOpen, setCanOpen] = useState(false);
  useEffect(() => {
    let active = true;
    desktopApi().then((api) => {
      if (active) {
        setCanOpen(typeof api?.open_mic_settings === "function");
      }
    });
    return () => {
      active = false;
    };
  }, []);
  const { settings } = issue;

  return (
    <div
      className="space-y-2 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-rose-600 text-xs dark:text-rose-400"
      role="alert"
    >
      <p className="flex items-start gap-2">
        <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span>{issue.text}</span>
      </p>
      {settings && canOpen && (
        <button
          className="flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 font-semibold text-foreground hover:bg-secondary"
          onClick={async () => {
            const api = await desktopApi();
            await api?.open_mic_settings?.(settings);
          }}
          type="button"
        >
          <Settings aria-hidden="true" className="h-3.5 w-3.5" />
          {settings === "privacy"
            ? t("Mở cài đặt quyền micro")
            : t("Mở cài đặt âm thanh")}
        </button>
      )}
    </div>
  );
}
