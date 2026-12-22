import { useEffect, useId, useState } from "react";
import { t } from "@/i18n";
import { fetchGpuMemory, type GpuMemoryInfo, saveGpuMemory } from "../api";

/** Đọc lại sau khi đổi mô hình: nơi dùng đổi `key` để component mount lại. */
interface GpuMemoryPanelProps {
  apiUrl: string;
  enabled: boolean;
}

const LEVELS_GB = [2, 3, 4, 6, 8, 12, 16, 24];

/** Giới hạn VRAM cho mô hình GPU. Card 4 GB từng treo máy khi đọc bài dài vì app
 *  giữ mãi các CUDA graph; mức "Tự động" đã đủ cho đa số máy, ô chọn để người
 *  dùng hạ thấp hơn khi máy còn chạy app nặng khác (game, dựng video...), nên để
 *  trong mục Nâng cao đóng sẵn. */
export function GpuMemoryPanel({ apiUrl, enabled }: GpuMemoryPanelProps) {
  const selectId = useId();
  const [info, setInfo] = useState<GpuMemoryInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const controller = new AbortController();
    setMessage("");
    fetchGpuMemory(apiUrl, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) {
          setInfo(result);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setInfo(null);
        }
      });
    return () => controller.abort();
  }, [apiUrl, enabled]);

  if (!info?.available) {
    return null;
  }

  const total = info.total_gb ?? 0;
  const levels = LEVELS_GB.filter((level) => level < total);
  if (info.limit_gb !== null && !levels.includes(info.limit_gb)) {
    levels.push(info.limit_gb);
    levels.sort((a, b) => a - b);
  }

  const handleChange = async (value: string) => {
    const limit = value === "auto" ? null : Number(value);
    setSaving(true);
    setMessage(t("Đang áp dụng..."));
    try {
      setInfo(await saveGpuMemory(apiUrl, limit));
      setMessage(t("✓ Đã áp dụng ngay, không cần khởi động lại."));
    } catch (error) {
      setMessage(
        error instanceof Error && error.message
          ? error.message
          : t("Không lưu được mức bộ nhớ card đồ họa. Thử lại sau.")
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <details className="mt-3">
      <summary className="cursor-pointer py-2 font-semibold text-sm">
        {t("Nâng cao")}
      </summary>
      <div className="settings-card mt-2 space-y-3">
        <label className="settings-card-title" htmlFor={selectId}>
          {t("Bộ nhớ card đồ họa")}
        </label>
        <p className="settings-help">
          {t(
            "App tự chọn mức phù hợp. Chỉ hạ xuống nếu máy bị chậm khi vừa đọc bài vừa chơi game hoặc dựng video."
          )}
        </p>
        <select
          className="w-full rounded-xl border border-border bg-secondary/50 px-3 py-2"
          disabled={saving}
          id={selectId}
          onChange={(event) => handleChange(event.target.value)}
          value={info.limit_gb === null ? "auto" : String(info.limit_gb)}
        >
          <option value="auto">{t("Tự động (khuyên dùng)")}</option>
          {levels.map((level) => (
            <option key={level} value={String(level)}>
              {t("Tối đa")} {level} GB
            </option>
          ))}
        </select>
        {message && (
          <p aria-live="polite" className="settings-help" role="status">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
