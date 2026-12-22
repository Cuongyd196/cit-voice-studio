import type React from "react";
import { useMemo } from "react";
import { t } from "@/i18n";
import { estimateSeconds, splitDuration } from "../speech-estimate";

interface EstimatedDurationProps {
  /** Tốc độ đang chọn. */
  speed: number;
  text: string;
  /** Giọng đang chọn đọc chậm hay nhanh hơn mức chung (``voiceFactor``). */
  voicePace: number;
}

/** "~14 giây", "~2 phút 5 giây": đổi ngay khi sửa chữ, đổi giọng hoặc tốc độ. */
export const EstimatedDuration: React.FC<EstimatedDurationProps> = ({
  text,
  speed,
  voicePace,
}) => {
  const { minutes, seconds } = useMemo(
    () => splitDuration(estimateSeconds(text, speed, voicePace)),
    [text, speed, voicePace]
  );
  return (
    <span
      title={t(
        "Ước tính theo giọng và tốc độ đang chọn. Càng tạo nhiều bài bằng một giọng, con số càng sát."
      )}
    >
      {minutes > 0
        ? t("~{0} phút {1} giây", minutes, seconds)
        : t("~{0} giây", seconds)}
    </span>
  );
};
