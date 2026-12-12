import { Download, Languages, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";
import { t, uiLanguage } from "@/i18n";
import { useModelDownload } from "../hooks/useModelDownload";
import { ModelOperationStatus } from "./model-operation-status";

/** Đầu mã mô hình, khớp KOKORO_ID và SUPERTONIC_ID trong apps/model_catalog.py. Gợi ý bản CPU
 *  của Kokoro vì chạy được trên mọi máy, không phải cài thêm thư viện GPU. */
const SUGGESTIONS = [
  {
    prefix: "Kokoro-82M (Multilingual)",
    name: "Kokoro",
    note: t("8 ngôn ngữ, giọng bản xứ"),
  },
  {
    prefix: "Supertonic 3",
    name: "Supertonic",
    note: t("31 ngôn ngữ"),
  },
];
const isForeignModel = (id?: string | null) =>
  Boolean(id && (id.startsWith("Kokoro") || id.startsWith("Supertonic")));

/** Người dùng giao diện tiếng Anh chưa có mô hình nào ngoài tiếng Việt: gợi ý tải.
 *  Luôn được dựng (kể cả ở tab khác) để thấy lúc tải xong mà chuyển giọng. */
export const ForeignVoicesHint: React.FC<{
  apiUrl: string;
  connected: boolean;
  onDismiss: () => void;
  onModelSwitched: (modelName: string) => void;
  /** Đang ở tab đọc văn bản và người dùng chưa tắt gợi ý. */
  visible: boolean;
}> = ({ apiUrl, connected, onDismiss, onModelSwitched, visible }) => {
  const { models, status, busy, cancelling, error, download, cancel } =
    useModelDownload(apiUrl, connected && uiLanguage !== "vi");
  const running = status.state === "downloading" || status.state === "applying";
  const mine = isForeignModel(status.model_id);

  // Tải xong server đã chuyển mô hình: báo để nạp lại danh sách giọng.
  const wasRunning = useRef(false);
  useEffect(() => {
    const finished = wasRunning.current && status.state === "ready";
    wasRunning.current = running;
    if (finished && status.model_id) {
      onModelSwitched(status.model_id);
    }
  }, [running, status.state, status.model_id, onModelSwitched]);

  const installed = models.some((m) => m.downloaded && isForeignModel(m.id));
  const choices = SUGGESTIONS.flatMap((suggestion) => {
    const model = models.find((m) => m.id.startsWith(suggestion.prefix));
    return model && model.compatible !== false
      ? [{ ...suggestion, id: model.id, bytes: model.approx_bytes ?? 0 }]
      : [];
  });
  const progress = mine && (running || error !== null);
  if (
    !visible ||
    uiLanguage === "vi" ||
    !(progress || (choices.length > 0 && !installed))
  ) {
    return null;
  }
  return (
    <section
      aria-label={t("Giọng đọc tiếng nước ngoài")}
      className={`relative mx-6 my-3 text-sm ${progress ? "" : "rounded-xl border border-brand-500/30 bg-brand-500/10 p-3 pr-10"}`}
    >
      {progress ? (
        <ModelOperationStatus
          busy={busy}
          cancelling={cancelling}
          error={error}
          modelName={
            SUGGESTIONS.find((s) => status.model_id?.startsWith(s.prefix))
              ?.name ?? ""
          }
          onCancel={cancel}
          onRetry={() => {
            if (status.model_id) {
              download(status.model_id);
            }
          }}
          status={status}
        />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-80">
            <strong className="flex items-center gap-2">
              <Languages aria-hidden="true" className="shrink-0" size={16} />
              {t("Bạn đọc tiếng Anh hay ngôn ngữ khác?")}
            </strong>
            <p className="mt-0.5 text-muted-foreground">
              {t(
                "Giọng có sẵn là giọng Việt. Tải miễn phí giọng nước ngoài, tải một lần rồi dùng không cần mạng."
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {choices.map((choice) => (
              <button
                className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-left hover:border-brand-500 disabled:opacity-50"
                disabled={busy}
                key={choice.id}
                onClick={() => download(choice.id)}
                type="button"
              >
                <Download aria-hidden="true" size={16} />
                <span>
                  <span className="block font-semibold">
                    {t("Tải {0}", choice.name)}
                  </span>
                  <span className="block text-muted-foreground text-xs">
                    {choice.note} · ~{Math.round(choice.bytes / 1024 ** 2)} MB
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
      <button
        aria-label={t("Ẩn gợi ý")}
        className="absolute top-2 right-2 rounded-lg p-1 hover:bg-brand-500/20"
        onClick={onDismiss}
        type="button"
      >
        <X size={16} />
      </button>
    </section>
  );
};
