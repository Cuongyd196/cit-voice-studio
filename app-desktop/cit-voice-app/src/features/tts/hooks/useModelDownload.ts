import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelModelDownload,
  fetchDownloadStatus,
  fetchModels,
  startModelDownload,
  startOfflinePackInstall,
  switchModel,
} from "../api";
import type { DownloadState, ModelFamily, ModelOption } from "../types";

const TRANG_THAI_RONG: DownloadState = {
  state: "idle",
  model_id: null,
  percent: 0,
  done_bytes: 0,
  total_bytes: 0,
  current_file: "",
  message: "",
};

/** Máy chủ còn bận khởi động thì hỏi lại danh sách mô hình sau chừng này. */
const CHO_HOI_LAI_MS = 2000;
/** Hỏng liên tiếp chừng này lần mới báo lỗi, vì lúc mới mở app hỏng là bình thường. */
const SO_LAN_IM_LANG = 3;

/** Danh sách lần trước: mở lại Cài đặt thì hiện ngay, rồi mới cập nhật. */
let daCo: {
  apiUrl: string;
  current: string | null;
  families: ModelFamily[];
  models: ModelOption[];
} | null = null;

/** Tin đã đóng. Máy chủ còn nhớ kết quả lần tải trước, nên mở lại Cài đặt không
 * được hiện lại đúng tin đó. */
let daDong: string | null = null;

function khoa(st: DownloadState): string {
  return [st.state, st.task, st.model_id, st.pack, st.message].join("|");
}

/** Khoảng poll khi đang tải. Đủ mượt cho thanh tiến trình, đủ rẻ cho backend. */
const NHIP_POLL_MS = 1000;

/**
 * Máy trạng thái cho việc tải & áp dụng mô hình.
 *
 * Việc tải sống ở thread nền phía server, nên đóng modal không ngắt nó - mở
 * lại, lần poll đầu tiên vẽ lại đúng tiến trình. Hook này không lưu gì cả.
 */
export function useModelDownload(apiUrl: string, enabled: boolean) {
  const [models, setModels] = useState<ModelOption[]>(() =>
    daCo?.apiUrl === apiUrl ? daCo.models : []
  );
  const [families, setFamilies] = useState<ModelFamily[]>(() =>
    daCo?.apiUrl === apiUrl ? daCo.families : []
  );
  const [soLanHong, setSoLanHong] = useState(0);
  const [current, setCurrent] = useState<string | null>(() =>
    daCo?.apiUrl === apiUrl ? daCo.current : null
  );
  const [status, setStatus] = useState<DownloadState>(TRANG_THAI_RONG);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetchModels(apiUrl);
      if (res.models) {
        setModels(res.models);
        setFamilies(res.families);
        daCo = {
          apiUrl,
          current: res.current?.name ?? null,
          families: res.families,
          models: res.models,
        };
      }
      if (res.current?.name) {
        setCurrent(res.current.name);
      }
      setSoLanHong(0);
      return true;
    } catch {
      // Máy chủ chưa sẵn sàng là chuyện bình thường lúc mới mở app.
      setSoLanHong((n) => n + 1);
      return false;
    }
  }, [apiUrl]);

  const dungPoll = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const batPoll = useCallback(() => {
    if (timerRef.current !== null) {
      return;
    }
    timerRef.current = setInterval(async () => {
      try {
        const st = await fetchDownloadStatus(apiUrl);
        if (st.state === "downloading" || st.state === "applying") {
          setStatus(st);
          return;
        }
        dungPoll();
        // Lấy danh sách trước: badge "Chưa tải" / "Đang dùng" đổi cùng lúc với tin báo.
        await refresh();
        setStatus(st);
        setBusy(false);
        setCancelling(false);
        setError(st.state === "error" ? st.message : null);
      } catch {
        dungPoll();
        setBusy(false);
      }
    }, NHIP_POLL_MS);
  }, [apiUrl, dungPoll, refresh]);

  // Lúc mở: nạp danh sách, và bắt lại nhịp poll nếu server đang tải dở.
  useEffect(() => {
    if (!enabled) {
      return;
    }
    let huy = false;
    let hoiLai: ReturnType<typeof setTimeout> | undefined;

    const layDanhSach = async (): Promise<void> => {
      const xong = await refresh();
      if (!(xong || huy)) {
        hoiLai = setTimeout(layDanhSach, CHO_HOI_LAI_MS);
      }
    };
    void layDanhSach();
    void (async () => {
      try {
        const st = await fetchDownloadStatus(apiUrl);
        if (huy || khoa(st) === daDong) {
          return;
        }
        setStatus(st);
        if (st.state === "downloading" || st.state === "applying") {
          setBusy(true);
          batPoll();
        }
      } catch {
        // bỏ qua
      }
    })();

    return () => {
      huy = true;
      clearTimeout(hoiLai);
      dungPoll();
    };
  }, [enabled, apiUrl, refresh, batPoll, dungPoll]);

  const download = useCallback(
    async (modelId: string, pack: string | null = null) => {
      daDong = null;
      setError(null);
      setCancelling(false);
      setBusy(true);
      setStatus({
        ...TRANG_THAI_RONG,
        state: "downloading",
        model_id: modelId,
        pack,
      });
      try {
        await startModelDownload(apiUrl, modelId, true, pack);
        batPoll();
      } catch (e) {
        setBusy(false);
        const message = e instanceof Error ? e.message : String(e);
        setStatus({
          ...TRANG_THAI_RONG,
          state: "error",
          model_id: modelId,
          message,
        });
        setError(message);
      }
    },
    [apiUrl, batPoll]
  );

  const installOfflinePack = useCallback(
    async (path: string) => {
      daDong = null;
      const dangCai: DownloadState = {
        ...TRANG_THAI_RONG,
        state: "downloading",
        task: "offline_pack",
        phase: "pack_check",
      };
      setError(null);
      setCancelling(false);
      setBusy(true);
      setStatus(dangCai);
      try {
        await startOfflinePackInstall(apiUrl, path);
        batPoll();
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        setBusy(false);
        setStatus({ ...dangCai, state: "error", message });
        setError(message);
      }
    },
    [apiUrl, batPoll]
  );

  const apply = useCallback(
    async (modelId: string) => {
      setError(null);
      setCancelling(false);
      setBusy(true);
      setStatus({ ...TRANG_THAI_RONG, state: "applying", model_id: modelId });
      try {
        await switchModel(apiUrl, modelId, "auto");
        await refresh();
        setStatus({
          ...TRANG_THAI_RONG,
          state: "ready",
          model_id: modelId,
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        setStatus({
          ...TRANG_THAI_RONG,
          state: "error",
          model_id: modelId,
          message,
        });
        setError(message);
      } finally {
        setBusy(false);
      }
    },
    [apiUrl, refresh]
  );

  const cancel = useCallback(async () => {
    setCancelling(true);
    try {
      await cancelModelDownload(apiUrl);
    } catch (e) {
      setCancelling(false);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [apiUrl]);

  const dismiss = useCallback(() => {
    daDong = khoa(status);
    setStatus(TRANG_THAI_RONG);
    setError(null);
  }, [status]);

  return {
    families,
    models,
    /** Chưa lấy được danh sách sau vài lần hỏi (app vẫn tự hỏi lại). */
    listError: models.length === 0 && soLanHong >= SO_LAN_IM_LANG,
    current,
    status,
    busy,
    cancelling,
    error,
    download,
    installOfflinePack,
    apply,
    cancel,
    dismiss,
    refresh,
  };
}
