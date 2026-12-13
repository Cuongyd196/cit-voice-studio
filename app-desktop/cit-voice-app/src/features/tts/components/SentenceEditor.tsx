import {
  Check,
  ListOrdered,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { t } from "@/i18n";
import {
  applyHistorySegment,
  fetchHistorySegments,
  type HistoryApiEntry,
  type HistorySegment,
  type HistorySegments,
  previewHistorySegment,
  type SegmentPreview,
} from "../api";
import type { HistoryEntry } from "../types";

interface SentenceEditorProps {
  apiUrl: string;
  item: HistoryEntry;
  onClose: () => void;
  /** Đã ghép câu mới vào bài: thay mục trong danh sách (audio đã đổi). */
  onUpdated: (entry: HistoryApiEntry) => void;
}

const TRAILING_SLASHES = /\/+$/;

/** "mm:ss" (hoặc "h:mm:ss" với bài dài) cho mốc bắt đầu của câu. */
function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Sửa từng câu của một bản đã tạo: nghe đúng câu, đọc lại (lấy mẫu khác) hoặc sửa
 * chữ rồi đọc lại, nghe thử, rồi mới chọn giữ - server ghép câu mới vào file, không
 * tạo lại cả bài.
 */
export const SentenceEditor: React.FC<SentenceEditorProps> = ({
  apiUrl,
  item,
  onClose,
  onUpdated,
}) => {
  const base = apiUrl.replace(TRAILING_SLASHES, "");
  const entryId = item.serverId ?? item.id;
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopAtRef = useRef<number | null>(null);
  const playTokenRef = useRef(0);
  // Đổi sau mỗi lần ghép: trình duyệt không phát lại audio cũ đã lưu đệm.
  const [version, setVersion] = useState(() => Date.now());
  const [data, setData] = useState<HistorySegments | null>(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("");
  const [playing, setPlaying] = useState<string | null>(null);
  const [editing, setEditing] = useState<{
    index: number;
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [preview, setPreview] = useState<
    (SegmentPreview & { index: number }) | null
  >(null);
  const [rowError, setRowError] = useState<{
    index: number;
    text: string;
  } | null>(null);

  const load = useCallback(() => {
    fetchHistorySegments(apiUrl, entryId)
      .then((d) => {
        setData(d);
        setLoadError("");
      })
      .catch((e) => setLoadError(errorText(e)));
  }, [apiUrl, entryId]);

  useEffect(load, [load]);

  const stop = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
    }
    playTokenRef.current++;
    stopAtRef.current = null;
    setPlaying(null);
  }, []);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      audioRef.current?.pause();
      if (previous instanceof HTMLElement) {
        previous.focus();
      }
    };
  }, [onClose]);

  const play = (key: string, url: string, start = 0, end?: number) => {
    if (playing === key) {
      stop();
      return;
    }
    let audio = audioRef.current;
    if (!audio) {
      audio = new Audio();
      audioRef.current = audio;
      audio.addEventListener("ended", () => {
        stopAtRef.current = null;
        setPlaying(null);
      });
    }
    const a = audio;
    // Lần bấm mới hơn thay lần cũ: lần cũ còn chờ tải thì thôi, không phát nhầm câu.
    const token = ++playTokenRef.current;
    // timeupdate chỉ báo ~4 lần/giây, dừng theo nó sẽ lố sang câu sau; kiểm tra
    // mỗi khung hình thì dừng đúng cuối câu.
    const watch = () => {
      if (token !== playTokenRef.current || a.paused) {
        return;
      }
      if (stopAtRef.current !== null && a.currentTime >= stopAtRef.current) {
        a.pause();
        stopAtRef.current = null;
        setPlaying(null);
        return;
      }
      requestAnimationFrame(watch);
    };
    const begin = () => {
      if (token !== playTokenRef.current) {
        return;
      }
      a.currentTime = start;
      stopAtRef.current = end ?? null;
      a.play()
        .then(() => requestAnimationFrame(watch))
        .catch(() => setPlaying(null));
    };
    a.pause();
    setPlaying(key);
    if (a.src === url) {
      begin();
    } else {
      a.src = url;
      a.addEventListener("loadedmetadata", begin, { once: true });
      a.load();
    }
  };

  const audioUrl = `${base}/api/history/${encodeURIComponent(entryId)}/audio?v=${version}`;

  const regenerate = async (seg: HistorySegment, text?: string) => {
    stop();
    setBusy(seg.index);
    setRowError(null);
    try {
      const p = await previewHistorySegment(apiUrl, entryId, seg.index, text);
      setPreview({ ...p, index: seg.index });
      setEditing(null);
      play(`p${seg.index}`, `${base}${p.audio_url}`);
    } catch (e) {
      setRowError({ index: seg.index, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const keep = async () => {
    if (!preview) {
      return;
    }
    stop();
    setBusy(preview.index);
    setRowError(null);
    try {
      const entry = await applyHistorySegment(
        apiUrl,
        entryId,
        preview.index,
        preview.preview_id,
        preview.text
      );
      setPreview(null);
      setVersion(Date.now());
      onUpdated(entry);
      load();
    } catch (e) {
      setRowError({ index: preview.index, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const query = filter.trim().toLowerCase();
  const segments = (data?.segments ?? []).filter(
    (s) => !query || s.text.toLowerCase().includes(query)
  );
  const locked = busy !== null || !data?.same_model;

  return (
    <div
      aria-labelledby={titleId}
      aria-modal="true"
      className="settings-overlay fixed inset-0 z-[60]"
      role="dialog"
    >
      <div className="settings-dialog sentence-dialog">
        <header className="settings-header">
          <div className="flex min-w-0 items-center gap-3">
            <span className="settings-header-icon">
              <ListOrdered size={22} />
            </span>
            <div className="min-w-0">
              <h2 id={titleId}>{t("Sửa từng câu")}</h2>
              <p>
                {t(
                  "Nghe từng câu, đọc lại câu bị sai rồi dùng bản mới. Không phải tạo lại cả bài."
                )}
              </p>
            </div>
          </div>
          <button
            aria-label={t("Đóng")}
            className="studio-icon-button"
            onClick={onClose}
            ref={closeRef}
            type="button"
          >
            <X size={20} />
          </button>
        </header>

        <div className="sentence-body">
          {data && !data.same_model && (
            <p className="sentence-notice" role="status">
              {t(
                "Bài này tạo bằng mô hình {0}. Hãy chuyển về mô hình đó (Cài đặt → Mô hình) rồi mới đọc lại câu, để giọng câu mới khớp với cả bài.",
                data.model ?? "?"
              )}
            </p>
          )}
          {loadError && (
            <p className="sentence-notice sentence-error" role="alert">
              {loadError}
            </p>
          )}
          {!(data || loadError) && (
            <p className="sentence-loading">
              <Loader2 className="h-4 w-4 animate-spin" />{" "}
              {t("Đang đọc các câu...")}
            </p>
          )}
          {data && data.segments.length > 8 && (
            <label className="dictionary-search">
              <Search aria-hidden="true" size={17} />
              <input
                aria-label={t("Tìm câu")}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={t("Tìm câu cần sửa...")}
                value={filter}
              />
            </label>
          )}

          <ol className="sentence-list">
            {segments.map((seg) => {
              const key = `s${seg.index}`;
              const isEditing = editing?.index === seg.index;
              const hasPreview = preview?.index === seg.index;
              const isBusy = busy === seg.index;
              return (
                <li
                  className={
                    hasPreview
                      ? "sentence-row sentence-row-preview"
                      : "sentence-row"
                  }
                  key={seg.index}
                >
                  <button
                    aria-label={
                      playing === key ? t("Tạm dừng") : t("Nghe câu này")
                    }
                    className="sentence-play"
                    onClick={() => play(key, audioUrl, seg.start, seg.end)}
                    type="button"
                  >
                    {playing === key ? (
                      <Pause className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current" />
                    )}
                  </button>
                  <span className="sentence-time">{clock(seg.start)}</span>
                  <div className="sentence-main">
                    {isEditing ? (
                      <textarea
                        aria-label={t("Chữ của câu")}
                        className="sentence-input"
                        onChange={(e) =>
                          setEditing({ index: seg.index, text: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            regenerate(seg, editing.text);
                          }
                        }}
                        rows={2}
                        value={editing.text}
                      />
                    ) : (
                      <p className="sentence-text">{seg.text}</p>
                    )}

                    {hasPreview && (
                      <div className="sentence-preview">
                        <button
                          className="sentence-chip"
                          onClick={() =>
                            play(`p${seg.index}`, `${base}${preview.audio_url}`)
                          }
                          type="button"
                        >
                          {playing === `p${seg.index}` ? (
                            <Pause className="h-3.5 w-3.5 fill-current" />
                          ) : (
                            <Play className="h-3.5 w-3.5 fill-current" />
                          )}
                          {t("Nghe bản mới")}
                        </button>
                        {preview.text !== seg.text && (
                          <span className="sentence-new-text">
                            {preview.text}
                          </span>
                        )}
                        <button
                          className="studio-primary sentence-keep"
                          disabled={busy !== null}
                          onClick={keep}
                          type="button"
                        >
                          <Check className="h-3.5 w-3.5" /> {t("Dùng bản này")}
                        </button>
                        <button
                          className="sentence-chip"
                          disabled={busy !== null}
                          onClick={() => {
                            stop();
                            setPreview(null);
                          }}
                          type="button"
                        >
                          {t("Giữ bản cũ")}
                        </button>
                      </div>
                    )}
                    {rowError?.index === seg.index && (
                      <p className="sentence-row-error" role="alert">
                        {rowError.text}
                      </p>
                    )}
                  </div>

                  <div className="sentence-actions">
                    {isBusy ? (
                      <span className="sentence-busy">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        {t("Đang đọc...")}
                      </span>
                    ) : isEditing ? (
                      <>
                        <button
                          className="studio-primary sentence-keep"
                          disabled={locked || !editing.text.trim()}
                          onClick={() => regenerate(seg, editing.text)}
                          type="button"
                        >
                          <RefreshCw className="h-3.5 w-3.5" /> {t("Đọc lại")}
                        </button>
                        <button
                          className="sentence-chip"
                          onClick={() => setEditing(null)}
                          type="button"
                        >
                          {t("Huỷ")}
                        </button>
                      </>
                    ) : (
                      <>
                        {data?.can_vary && (
                          <button
                            className="sentence-chip"
                            disabled={locked}
                            onClick={() => regenerate(seg)}
                            title={t("Đọc lại câu này, ra một cách đọc khác")}
                            type="button"
                          >
                            <RefreshCw className="h-3.5 w-3.5" /> {t("Tạo lại")}
                          </button>
                        )}
                        <button
                          className="sentence-chip"
                          disabled={locked}
                          onClick={() =>
                            setEditing({ index: seg.index, text: seg.text })
                          }
                          title={t(
                            "Sửa chữ rồi đọc lại, ví dụ viết rõ từ viết tắt"
                          )}
                          type="button"
                        >
                          <Pencil className="h-3.5 w-3.5" /> {t("Sửa chữ")}
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {data && segments.length === 0 && (
            <p className="sentence-loading">{t("Không có câu nào khớp.")}</p>
          )}
        </div>
      </div>
    </div>
  );
};
