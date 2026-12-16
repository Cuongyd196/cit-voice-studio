import { AlertTriangle, X } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { fetchHistoryInfo } from "../api";
import { formatBytes, isLowDisk } from "./HistoryStorageNote";

/** Nhắc TRƯỚC khi tạo rằng ổ lưu bản đã tạo sắp đầy. Bài chắc chắn không đủ chỗ thì
 *  máy chủ tự từ chối (`_require_disk_space` trong apps/web_stream.py). */
export const LowDiskNotice: React.FC<{
  apiUrl: string;
  connected: boolean;
  onOpenHistory: () => void;
  /** Đổi giá trị (số bản đã tạo) thì đọc lại chỗ trống. */
  refreshKey: number;
  visible: boolean;
}> = ({ apiUrl, connected, onOpenHistory, refreshKey, visible }) => {
  const [free, setFree] = useState<number | null>(null);
  const [dismissed, setDismissed] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey chỉ để đọc lại khi có bài mới
  useEffect(() => {
    if (!connected) {
      return;
    }
    const controller = new AbortController();
    fetchHistoryInfo(apiUrl, controller.signal)
      .then((info) => setFree(info.disk_free))
      .catch(() => undefined); // không đọc được thì thôi, đừng làm phiền
    return () => controller.abort();
  }, [apiUrl, connected, refreshKey]);

  if (!visible || dismissed || free === null || !isLowDisk(free)) {
    return null;
  }
  return (
    <div
      className="mx-6 mt-3 flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-700 text-xs dark:text-amber-300"
      role="status"
    >
      <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0" />
      <span className="flex-1">
        {t(
          "Ổ đĩa lưu bản đã tạo chỉ còn trống {0}. Mỗi giờ audio cần khoảng 350 MB, nên dọn bớt trước khi tạo bài dài.",
          formatBytes(free)
        )}
      </span>
      <button
        className="shrink-0 rounded-lg px-2 py-1 font-semibold hover:bg-amber-500/20"
        onClick={onOpenHistory}
        type="button"
      >
        {t("Xem bản đã tạo")}
      </button>
      <button
        aria-label={t("Đóng")}
        className="shrink-0 rounded-lg p-1 hover:bg-amber-500/20"
        onClick={() => setDismissed(true)}
        type="button"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
