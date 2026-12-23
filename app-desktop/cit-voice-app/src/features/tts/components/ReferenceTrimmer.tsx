import { Wand2 } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import {
  bestSelection,
  clampSelection,
  computePeaks,
  moveSelectionEdge,
  REF_MIN_SECONDS,
  REF_USED_SECONDS,
  type RefSelection,
  speechSecondsIn,
  speechSpans,
} from "../ref-audio";

interface ReferenceTrimmerProps {
  disabled?: boolean;
  onChange: (selection: RefSelection) => void;
  sampleRate: number;
  samples: Float32Array;
  selection: RefSelection;
}

// Số cột dạng sóng: đủ mịn cho khung rộng nhất của tab, tính một lần cho cả file.
const PEAK_BUCKETS = 600;
const HEIGHT = 64;
// Bấm cách mép đoạn chọn trong khoảng này (px) thì kéo mép, không dời cả đoạn.
const EDGE_GRAB_PX = 10;

type DragMode = "start" | "end" | "move";

const fmt = (s: number) => `${s.toFixed(1)}s`;

/**
 * Chọn đoạn giọng mẫu trên dạng sóng (issue #2): file dài hơn mẫu cần thì người
 * dùng tự chọn đoạn nói rõ nhất, thay vì app luôn lấy vài giây đầu file (đầu file
 * hay có nhạc intro, tiếng ồn, câu chào vấp).
 *
 * Kéo mép đoạn chọn trên dạng sóng để đổi đầu/cuối, kéo phần giữa để dời cả
 * đoạn; hai thanh trượt Bắt đầu/Kết thúc chỉnh chính xác và dùng được bằng bàn
 * phím. Mỗi mép đổi độc lập, mép kia giữ nguyên.
 */
export const ReferenceTrimmer: React.FC<ReferenceTrimmerProps> = ({
  samples,
  sampleRate,
  selection,
  onChange,
  disabled = false,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{ mode: DragMode; offset: number } | null>(null);
  const duration = samples.length / sampleRate;
  const spans = useMemo(
    () => speechSpans(samples, sampleRate),
    [samples, sampleRate]
  );
  // Báo kết quả của nút tự chọn; chỉnh tay sau đó thì lời báo hết đúng và tự ẩn.
  const [picked, setPicked] = useState<{
    selection: RefSelection;
    unchanged: boolean;
  } | null>(null);
  const pickBest = () => {
    const best = bestSelection(samples, sampleRate);
    const unchanged =
      Math.abs(best.start - selection.start) < 0.05 &&
      Math.abs(best.length - selection.length) < 0.05;
    setPicked({ selection: best, unchanged });
    onChange(best);
  };
  const peaks = useMemo(() => computePeaks(samples, PEAK_BUCKETS), [samples]);

  // Vẽ lại theo kích thước thật của khung (và mật độ điểm ảnh), màu lấy từ CSS
  // (`currentColor`) để theo giao diện sáng/tối.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const draw = () => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.round(HEIGHT * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        return;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, HEIGHT);
      ctx.fillStyle = getComputedStyle(canvas).color;
      const max = peaks.reduce((m, v) => (v > m ? v : m), 0) || 1;
      const barW = width / peaks.length;
      const mid = HEIGHT / 2;
      for (let i = 0; i < peaks.length; i++) {
        const h = Math.max(1, (peaks[i] / max) * (HEIGHT - 4));
        ctx.fillRect(i * barW, mid - h / 2, Math.max(1, barW - 0.5), h);
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [peaks]);

  const end = selection.start + selection.length;

  const timeAt = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    return ((clientX - rect.left) / Math.max(1, rect.width)) * duration;
  };

  const beginDrag = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect();
    const px = (seconds: number) => (seconds / duration) * rect.width;
    const x = clientX - rect.left;
    const toStart = Math.abs(x - px(selection.start));
    const toEnd = Math.abs(x - px(end));
    const t = timeAt(clientX, el);
    if (Math.min(toStart, toEnd) <= EDGE_GRAB_PX) {
      dragRef.current = { mode: toStart <= toEnd ? "start" : "end", offset: 0 };
    } else if (t > selection.start && t < end) {
      // Bấm trong đoạn chọn: kéo cả đoạn, giữ chỗ bấm dưới con trỏ.
      dragRef.current = { mode: "move", offset: t - selection.start };
    } else {
      // Bấm ngoài đoạn chọn: dời đoạn tới đó (giữa đoạn tại chỗ bấm).
      dragRef.current = { mode: "move", offset: selection.length / 2 };
    }
    dragTo(clientX, el);
  };

  const dragTo = (clientX: number, el: HTMLElement) => {
    const drag = dragRef.current;
    if (!drag) {
      return;
    }
    const t = timeAt(clientX, el);
    if (drag.mode === "move") {
      onChange(
        clampSelection(
          { start: t - drag.offset, length: selection.length },
          duration
        )
      );
    } else {
      onChange(moveSelectionEdge(selection, drag.mode, t, duration));
    }
  };

  const left = (selection.start / duration) * 100;
  const width = (selection.length / duration) * 100;

  return (
    <div className="space-y-2">
      <div
        className={`relative select-none overflow-hidden rounded-lg border border-border/70 bg-secondary/30 ${disabled ? "opacity-60" : "cursor-pointer"}`}
        onPointerDown={(e) => {
          if (disabled) {
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          beginDrag(e.clientX, e.currentTarget);
        }}
        onPointerMove={(e) => {
          if (!disabled && e.currentTarget.hasPointerCapture(e.pointerId)) {
            dragTo(e.clientX, e.currentTarget);
          }
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        style={{ height: HEIGHT }}
      >
        <canvas
          className="absolute inset-0 h-full w-full text-muted-foreground/50"
          ref={canvasRef}
        />
        <div
          className="pointer-events-none absolute inset-y-0 border-brand-500 border-x-2 bg-brand-500/20"
          style={{ left: `${left}%`, width: `${width}%` }}
        />
        {/* Tay nắm hai mép: vùng rộng hơn đường kẻ để dễ bấm. */}
        {!disabled &&
          [left, left + width].map((pos) => (
            <div
              className="pointer-events-none absolute inset-y-0 w-0"
              key={pos === left ? "start" : "end"}
              style={{ left: `${pos}%` }}
            >
              <div className="absolute top-1/2 h-6 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-500" />
            </div>
          ))}
      </div>

      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5 text-[12px] text-muted-foreground">
        <label htmlFor="ref-start">{t("Bắt đầu")}</label>
        <input
          className="h-1.5 cursor-pointer appearance-none rounded-lg bg-secondary accent-brand-500"
          disabled={disabled}
          id="ref-start"
          max={duration}
          min={0}
          onChange={(e) =>
            onChange(
              moveSelectionEdge(
                selection,
                "start",
                Number(e.target.value),
                duration
              )
            )
          }
          step={0.05}
          type="range"
          value={selection.start}
        />
        <span className="w-12 text-right font-mono">
          {fmt(selection.start)}
        </span>

        <label htmlFor="ref-end">{t("Kết thúc")}</label>
        <input
          className="h-1.5 cursor-pointer appearance-none rounded-lg bg-secondary accent-brand-500"
          disabled={disabled}
          id="ref-end"
          max={duration}
          min={0}
          onChange={(e) =>
            onChange(
              moveSelectionEdge(
                selection,
                "end",
                Number(e.target.value),
                duration
              )
            )
          }
          step={0.05}
          type="range"
          value={end}
        />
        <span className="w-12 text-right font-mono">{fmt(end)}</span>
      </div>

      <button
        className="flex items-center gap-1.5 rounded-lg border border-border bg-secondary px-2.5 py-1 font-semibold text-foreground text-xs hover:bg-secondary/70 disabled:opacity-50"
        disabled={disabled}
        onClick={pickBest}
        type="button"
      >
        <Wand2 aria-hidden="true" className="h-3.5 w-3.5 text-brand-500" />
        {t("Tự chọn đoạn tốt nhất")}
      </button>
      {picked?.selection === selection && (
        <p
          className="text-[12px] text-brand-700 dark:text-brand-300"
          role="status"
        >
          {picked.unchanged
            ? t("Đoạn đang chọn đã là đoạn tốt nhất.")
            : t("Đã chọn đoạn {0} – {1}.", fmt(selection.start), fmt(end))}
        </p>
      )}
      {!disabled && speechSecondsIn(spans, selection) < REF_MIN_SECONDS && (
        <p className="text-[12px] text-amber-700 dark:text-amber-300">
          {t(
            "Đoạn mẫu có ít hơn 3 giây tiếng nói nên giọng có thể không giống. Nên đọc liền 3–8 giây."
          )}
        </p>
      )}
      <p className="text-[12px] text-muted-foreground">
        {t(
          "Độ dài đoạn chọn: {0}. Kéo hai mép trên dạng sóng để chọn đúng phần có tiếng nói.",
          fmt(selection.length)
        )}
      </p>
      {selection.length > REF_USED_SECONDS && (
        <p className="text-[12px] text-amber-700 dark:text-amber-300">
          {t(
            "Mô hình dùng tối đa {0} giây: app tự rút ngắn khoảng lặng rồi lấy phần nhiều tiếng nói nhất trong đoạn này.",
            REF_USED_SECONDS
          )}
        </p>
      )}
    </div>
  );
};
