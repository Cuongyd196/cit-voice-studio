import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  X,
} from "lucide-react";
import { useEffect } from "react";
import { t } from "@/i18n";
import type { DownloadState } from "../types";

interface ModelOperationStatusProps {
  busy: boolean;
  cancelling: boolean;
  error: string | null;
  modelName: string;
  onCancel: () => void;
  /** Có thì hiện nút đóng, và tin báo thành công tự ẩn. */
  onDismiss?: () => void;
  onRetry?: () => void;
  status: DownloadState;
}

/** Tin báo thành công hiện chừng này rồi tự ẩn, khỏi che danh sách mô hình. */
const SUCCESS_VISIBLE_MS = 4000;
/** Cài từ file còn dặn chọn mô hình tiếp, nên để lâu hơn cho kịp đọc. */
const PACK_VISIBLE_MS = 10_000;

function size(bytes: number): string {
  return bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : `${Math.round(bytes / 1024 ** 2)} MB`;
}

function offlinePackTitle(status: DownloadState, cancelling: boolean): string {
  if (status.state === "downloading") {
    if (cancelling) {
      return t("Đang huỷ…");
    }
    return status.phase === "pack_check"
      ? t("Đang kiểm tra gói…")
      : t("Đang cài bộ hỗ trợ GPU…");
  }
  if (status.state === "ready") {
    return t("Đã cài xong");
  }
  return status.state === "cancelled"
    ? t("Đã huỷ cài")
    : t("Chưa hoàn tất thao tác");
}

function titleFor(status: DownloadState, cancelling: boolean): string {
  if (status.task === "offline_pack") {
    return offlinePackTitle(status, cancelling);
  }
  if (cancelling && status.state === "downloading") {
    return t("Đang huỷ tải…");
  }
  if (status.state === "applying") {
    return t("Đang áp dụng mô hình…");
  }
  if (status.state === "downloading") {
    if (status.phase === "gpu_setup") {
      return t("Đang cài bộ hỗ trợ GPU…");
    }
    if (status.phase === "gpu_download") {
      return t("Đang tải bộ hỗ trợ GPU…");
    }
    if (status.phase === "addon_setup") {
      return t("Đang cài bộ tách âm…");
    }
    return status.pack ? t("Đang tải gói ngôn ngữ…") : t("Đang tải mô hình…");
  }
  if (status.state === "ready") {
    return status.pack ? t("Đã thêm ngôn ngữ") : t("Mô hình đã sẵn sàng");
  }
  return status.state === "cancelled"
    ? t("Đã huỷ tải")
    : t("Chưa hoàn tất thao tác");
}

function helpFor(status: DownloadState, measured: boolean): string {
  if (status.state === "applying") {
    return t("Đang nạp dữ liệu vào bộ nhớ.");
  }
  if (status.phase === "gpu_download") {
    return t(
      "Mạng chậm hay bị đứt cũng không sao, ứng dụng tự tải tiếp. Tắt ứng dụng thì lần sau vẫn tải tiếp từ chỗ dở."
    );
  }
  if (status.phase === "pack_check") {
    return t("Đối chiếu từng file để chắc gói tải đủ và không bị sửa.");
  }
  if (status.phase === "gpu_setup") {
    return t("Đang chuẩn bị thư viện GPU. Lần đầu có thể mất vài phút.");
  }
  if (status.phase === "addon_setup") {
    return t(
      "Đang tải và cài bộ tách âm từ PyPI vào thư mục riêng. Lần đầu có thể mất vài phút."
    );
  }
  return measured
    ? t("Tải xong, ứng dụng sẽ tự áp dụng mô hình.")
    : t(
        "Đang kiểm tra các file cần tải. Tiến độ sẽ hiện khi bắt đầu nhận dữ liệu."
      );
}

function iconFor(running: boolean, failure: boolean, ready: boolean) {
  if (running) {
    return RefreshCw;
  }
  if (failure) {
    return AlertTriangle;
  }
  return ready ? CheckCircle2 : X;
}

export function ModelOperationStatus({
  busy,
  cancelling,
  error,
  modelName,
  onCancel,
  onDismiss,
  onRetry,
  status,
}: ModelOperationStatusProps) {
  const running = status.state === "downloading" || status.state === "applying";
  const failure = error || (status.state === "error" ? status.message : null);
  // Danh sách đã ghi "Đang dùng" nên tin này chỉ cần một dòng.
  const brief = status.state === "ready" && !failure;
  const isPack = status.task === "offline_pack";

  useEffect(() => {
    if (!(brief && onDismiss)) {
      return;
    }
    const timer = setTimeout(
      onDismiss,
      isPack ? PACK_VISIBLE_MS : SUCCESS_VISIBLE_MS
    );
    return () => clearTimeout(timer);
  }, [brief, isPack, onDismiss]);

  if (
    !(running || failure) &&
    status.state !== "ready" &&
    status.state !== "cancelled"
  ) {
    return null;
  }
  const Icon = iconFor(running, Boolean(failure), status.state === "ready");

  return (
    <section
      className="model-operation"
      data-brief={brief || undefined}
      data-state={failure ? "error" : status.state}
    >
      <div aria-live="polite" className="model-operation-heading" role="status">
        <Icon
          aria-hidden="true"
          className={running ? "motion-safe:animate-spin" : ""}
          size={20}
        />
        <div>
          {!(brief && isPack) && (
            <strong>{titleFor(status, cancelling)}</strong>
          )}
          <p className="model-operation-name">{modelName}</p>
        </div>
      </div>
      {onDismiss && !running && (
        <button
          aria-label={t("Đóng thông báo")}
          className="model-operation-close"
          onClick={onDismiss}
          type="button"
        >
          <X aria-hidden="true" size={16} />
        </button>
      )}
      {running && (
        <OperationProgress
          cancelling={cancelling}
          onCancel={onCancel}
          status={status}
        />
      )}
      {failure && (
        <p className="model-operation-help" role="alert">
          {failure}
        </p>
      )}
      {!(running || failure || brief) && status.message && (
        <p className="model-operation-help">{status.message}</p>
      )}
      {failure && !running && onRetry && (
        <button
          className="model-operation-button"
          disabled={busy}
          onClick={onRetry}
          type="button"
        >
          <Download aria-hidden="true" size={14} /> {t("Thử lại")}
        </button>
      )}
    </section>
  );
}

function cancelLabel(status: DownloadState, cancelling: boolean): string {
  if (cancelling) {
    return t("Đang huỷ…");
  }
  return status.task === "offline_pack" ? t("Huỷ") : t("Huỷ tải");
}

function OperationProgress({
  status,
  cancelling,
  onCancel,
}: Pick<ModelOperationStatusProps, "status" | "cancelling" | "onCancel">) {
  const measured =
    status.state === "downloading" &&
    status.phase !== "gpu_setup" &&
    status.phase !== "addon_setup" &&
    status.total_bytes > 0;
  const percent = Math.min(100, Math.max(0, Math.round(status.percent)));
  return (
    <>
      <p className="model-operation-help">{helpFor(status, measured)}</p>
      <div
        aria-label={
          status.state === "applying"
            ? t("Tiến trình áp dụng mô hình")
            : t("Tiến trình tải mô hình")
        }
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={measured ? percent : undefined}
        aria-valuetext={
          measured ? `${percent}%` : t("Đang xử lý, chưa có phần trăm tiến độ")
        }
        className="model-operation-track"
        role="progressbar"
      >
        <div
          className={measured ? "" : "motion-safe:animate-pulse"}
          style={{ width: measured ? `${percent}%` : "40%" }}
        />
      </div>
      <div className="model-operation-details">
        <span className="model-operation-file" title={status.current_file}>
          {status.current_file ||
            (status.state === "applying"
              ? t("Đang khởi tạo mô hình")
              : t("Đang chuẩn bị…"))}
        </span>
        {measured && (
          <strong>
            {percent}% · {size(status.done_bytes)} / {size(status.total_bytes)}
          </strong>
        )}
      </div>
      {status.state === "downloading" && (
        <button
          className="model-operation-button"
          disabled={cancelling}
          onClick={onCancel}
          type="button"
        >
          <X aria-hidden="true" size={14} />
          {cancelLabel(status, cancelling)}
        </button>
      )}
    </>
  );
}
