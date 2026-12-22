import {
  Check,
  ListOrdered,
  Loader2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Undo2,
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
  undoHistorySegment,
} from "../api";
import { nextSentence } from "../playback";
import type { HistoryEntry } from "../types";

interface SentenceEditorProps {
  apiUrl: string;
  /** Nghe hết một câu thì phát luôn câu kế tiếp. */
  autoNext: boolean;
  item: HistoryEntry;
  onAutoNextChange: (on: boolean) => void;
  onClose: () => void;
  /** Đã ghép câu mới vào bài: thay mục trong danh sách (audio đã đổi). */
  onUpdated: (entry: HistoryApiEntry) => void;
}

const TRAILING_SLASHES = /\/+$/;
const SHORTCUTS = new Set([
  "ArrowDown",
  "ArrowUp",
  "Enter",
  "KeyE",
  "KeyR",
  "Space",
]);

/** "mm:ss" (hoặc "h:mm:ss" với bài dài) cho mốc bắt đầu của câu. */
function clock(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** Mở ô sửa chữ là gõ được ngay, con trỏ ở cuối câu. */
function focusInput(input: HTMLTextAreaElement | null): void {
  input?.focus();
  input?.setSelectionRange(input.value.length, input.value.length);
}

/** Phím đang dành cho ô nhập chữ, hoặc cho nút đang được chọn bằng phím Tab. */
function keyBelongsTo(
  target: EventTarget | null,
  key: string,
  tabbed: boolean
): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target.matches("textarea, input:not([type=checkbox])")) {
    return true;
  }
  return (
    tabbed &&
    (key === " " || key === "Enter") &&
    target.matches("button, input")
  );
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
  autoNext,
  item,
  onAutoNextChange,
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
  const listRef = useRef<HTMLOListElement>(null);
  // Vòng theo dõi phát chạy ngoài React: đọc công tắc và danh sách đang hiện qua ref,
  // nên đổi công tắc hoặc lọc câu giữa lúc nghe là có tác dụng ngay.
  const queueRef = useRef<{ autoNext: boolean; segments: HistorySegment[] }>({
    autoNext,
    segments: [],
  });
  // Đổi sau mỗi lần ghép: trình duyệt không phát lại audio cũ đã lưu đệm.
  const [version, setVersion] = useState(() => Date.now());
  const [data, setData] = useState<HistorySegments | null>(null);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("");
  // Câu mà phím tắt tác động: câu vừa nghe, vừa sửa, hoặc chọn bằng phím mũi tên.
  const [selected, setSelected] = useState<number | null>(null);
  // Đang chọn nút bằng phím Tab (chưa bấm chuột lại): Space/Enter bấm đúng nút đó.
  // Không dùng :focus-visible vì Chrome bật nó cả khi gõ phím sau một cú bấm chuột.
  const tabbedRef = useRef(false);
  const keyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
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
        return;
      }
      if (event.key === "Tab") {
        tabbedRef.current = true;
      }
      keyRef.current(event);
    };
    const handlePointer = () => {
      tabbedRef.current = false;
    };
    document.addEventListener("keydown", handleKey);
    document.addEventListener("pointerdown", handlePointer, true);
    return () => {
      document.removeEventListener("keydown", handleKey);
      document.removeEventListener("pointerdown", handlePointer, true);
      audioRef.current?.pause();
      if (previous instanceof HTMLElement) {
        previous.focus();
      }
    };
  }, [onClose]);

  // Câu đang phát luôn nằm trong khung nhìn khi app tự chuyển câu.
  useEffect(() => {
    if (playing?.startsWith("s")) {
      listRef.current
        ?.querySelector(`[data-sentence="${playing}"]`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [playing]);

  const play = (key: string, url: string, seg?: HistorySegment) => {
    if (playing === key) {
      stop();
      return;
    }
    // Thanh phát ở dưới có thể đang phát chính bài này: không để hai tiếng chồng nhau.
    for (const other of document.querySelectorAll("audio")) {
      other.pause();
    }
    let current = seg;
    if (seg) {
      setSelected(seg.index);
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
        const { autoNext: on, segments: queue } = queueRef.current;
        const next = on && current ? nextSentence(queue, current.index) : null;
        if (next && current) {
          // Câu liền sau: để file chạy tiếp, giữ nguyên quãng nghỉ giữa hai câu.
          if (next.index !== current.index + 1) {
            a.currentTime = next.start;
          }
          current = next;
          stopAtRef.current = next.end;
          setPlaying(`s${next.index}`);
          setSelected(next.index);
          requestAnimationFrame(watch);
          return;
        }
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
      a.currentTime = seg?.start ?? 0;
      stopAtRef.current = seg?.end ?? null;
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

  const audioUrlOf = (v: number) =>
    `${base}/api/history/${encodeURIComponent(entryId)}/audio?v=${v}`;
  const audioUrl = audioUrlOf(version);
  const query = filter.trim().toLowerCase();
  const matching = (list: HistorySegment[]) =>
    list.filter((s) => !query || s.text.toLowerCase().includes(query));

  /** Audio của bài vừa đổi: nạp lại vị trí các câu, trả về danh sách mới. */
  const refresh = async (entry: HistoryApiEntry) => {
    const v = Date.now();
    setVersion(v);
    onUpdated(entry);
    const fresh = await fetchHistorySegments(apiUrl, entryId);
    setData(fresh);
    return { list: matching(fresh.segments), url: audioUrlOf(v) };
  };

  /** Xử lý xong một câu thì nghe tiếp từ câu sau, nếu đang bật tự phát. */
  const continueAfter = (
    index: number,
    list: HistorySegment[],
    url: string
  ) => {
    const next = queueRef.current.autoNext ? nextSentence(list, index) : null;
    if (next && audioRef.current) {
      play(`s${next.index}`, url, next);
    }
  };

  const regenerate = async (seg: HistorySegment, text?: string) => {
    stop();
    setSelected(seg.index);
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
      const { list, url } = await refresh(entry);
      continueAfter(preview.index, list, url);
    } catch (e) {
      setRowError({ index: preview.index, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const discard = () => {
    if (!preview) {
      return;
    }
    stop();
    setPreview(null);
    continueAfter(preview.index, segments, audioUrl);
  };

  const undo = async (seg: HistorySegment) => {
    stop();
    setSelected(seg.index);
    setBusy(seg.index);
    setRowError(null);
    try {
      await refresh(await undoHistorySegment(apiUrl, entryId, seg.index));
    } catch (e) {
      setRowError({ index: seg.index, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };

  const startEditing = (seg: HistorySegment) => {
    // Đang nghe mà bấm sửa: dừng lại, không trôi sang câu khác.
    stop();
    setSelected(seg.index);
    setEditing({ index: seg.index, text: seg.text });
  };

  const segments = matching(data?.segments ?? []);
  useEffect(() => {
    queueRef.current = { autoNext, segments };
  });
  const listening = playing?.startsWith("s") ?? false;
  const locked = busy !== null || !data?.same_model;

  const moveSelection = (step: number) => {
    const at = segments.findIndex((s) => s.index === selected);
    const target =
      at < 0
        ? segments[0]
        : segments[Math.min(Math.max(at + step, 0), segments.length - 1)];
    if (!target || target.index === selected) {
      return;
    }
    setSelected(target.index);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-sentence="s${target.index}"]`)
      ?.focus();
    if (listening) {
      play(`s${target.index}`, audioUrl, target);
    }
  };

  const runShortcut = (code: string) => {
    const seg = segments.find((s) => s.index === selected) ?? segments[0];
    if (code === "ArrowDown" || code === "ArrowUp") {
      moveSelection(code === "ArrowDown" ? 1 : -1);
    } else if (code === "Space" && playing) {
      stop();
    } else if (code === "Space" && seg) {
      play(`s${seg.index}`, audioUrl, seg);
    } else if (code === "KeyR" && seg && data?.can_vary && !locked) {
      regenerate(seg);
    } else if (code === "KeyE" && seg && !locked) {
      startEditing(seg);
    } else if (code === "Enter" && preview && busy === null) {
      keep();
    }
  };

  const handleShortcut = (event: KeyboardEvent) => {
    // event.code: đúng phím kể cả khi đang bật bộ gõ tiếng Việt.
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      !SHORTCUTS.has(event.code) ||
      keyBelongsTo(event.target, event.key, tabbedRef.current)
    ) {
      return;
    }
    event.preventDefault();
    if (!event.repeat || event.code.startsWith("Arrow")) {
      runShortcut(event.code);
    }
  };
  useEffect(() => {
    keyRef.current = handleShortcut;
  });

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

        {data && data.segments.length > 1 && (
          <div className="sentence-toolbar">
            <button
              className="sentence-chip"
              disabled={!listening && segments.length === 0}
              onClick={() => {
                if (listening) {
                  stop();
                  return;
                }
                onAutoNextChange(true);
                play(`s${segments[0].index}`, audioUrl, segments[0]);
              }}
              type="button"
            >
              {listening ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              {listening ? t("Dừng") : t("Nghe từ đầu")}
            </button>
            <label className="sentence-auto">
              {t("Tự phát câu tiếp theo")}
              <input
                checked={autoNext}
                className="studio-switch"
                onChange={(e) => onAutoNextChange(e.target.checked)}
                type="checkbox"
              />
            </label>
          </div>
        )}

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

          <ol className="sentence-list" ref={listRef}>
            {segments.map((seg) => {
              const key = `s${seg.index}`;
              const isEditing = editing?.index === seg.index;
              const hasPreview = preview?.index === seg.index;
              const isBusy = busy === seg.index;
              return (
                <li
                  aria-current={playing === key ? "true" : undefined}
                  className={
                    hasPreview
                      ? "sentence-row sentence-row-preview"
                      : "sentence-row"
                  }
                  data-selected={selected === seg.index || undefined}
                  data-sentence={key}
                  key={seg.index}
                  tabIndex={-1}
                >
                  <button
                    aria-label={
                      playing === key ? t("Tạm dừng") : t("Nghe câu này")
                    }
                    className="sentence-play"
                    onClick={() => play(key, audioUrl, seg)}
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
                          if (e.key === "Escape") {
                            // Chỉ thôi sửa câu, không đóng cả hộp thoại.
                            e.stopPropagation();
                            setEditing(null);
                          } else if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            e.stopPropagation();
                            regenerate(seg, editing.text);
                          }
                        }}
                        ref={focusInput}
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
                          onClick={discard}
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
                        {seg.can_undo && (
                          <button
                            className="sentence-chip"
                            disabled={busy !== null}
                            onClick={() => undo(seg)}
                            title={t("Lấy lại bản cũ của câu này")}
                            type="button"
                          >
                            <Undo2 className="h-3.5 w-3.5" /> {t("Hoàn tác")}
                          </button>
                        )}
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
                          onClick={() => startEditing(seg)}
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
        {data && (
          <p className="sentence-keys">
            <kbd>Space</kbd> {t("phát/dừng")} <kbd>↑</kbd> <kbd>↓</kbd>{" "}
            {t("chuyển câu")}{" "}
            {data.can_vary && (
              <>
                <kbd>R</kbd> {t("tạo lại")}{" "}
              </>
            )}
            <kbd>E</kbd> {t("sửa chữ")} <kbd>Enter</kbd> {t("dùng bản mới")}
          </p>
        )}
      </div>
    </div>
  );
};
