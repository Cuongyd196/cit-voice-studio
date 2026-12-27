import { CheckCircle2, Download, FolderOpen } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { t, tServer } from "@/i18n";
import { downloadBlobAsFile, sanitizeFilename } from "../audio-engine";
import { desktopApi } from "../desktop-files";
import { srtBlob } from "../history";
import { exportVideo, type VideoQuality, videoSize } from "./export-video";
import { buildTimeline, formatClock, needsVoice, projectSrt } from "./timeline";
import type { VideoProject } from "./types";
import { VideoDialog } from "./VideoDialog";
import { discardVideoExport, saveVideoExport } from "./video-api";

type Step =
  | { name: "options"; error?: string }
  | { name: "running"; fraction: number; label: string }
  | {
      name: "done";
      error?: string;
      exportId: string;
      /** Nơi đã lưu; "" khi chưa lưu, hoặc trình duyệt tự tải xuống. */
      path: string;
      saved: boolean;
    };

interface ExportDialogProps {
  apiUrl: string;
  /** Tạo giọng cho các cảnh còn thiếu; ném lỗi nếu có cảnh không tạo được. */
  generateMissing: (
    signal: AbortSignal,
    onStep: (done: number, total: number) => void
  ) => Promise<void>;
  /** Dự án mới nhất, đọc lại sau khi tạo giọng xong. */
  getProject: () => VideoProject;
  onClose: () => void;
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const ExportDialog: React.FC<ExportDialogProps> = ({
  apiUrl,
  generateMissing,
  getProject,
  onClose,
}) => {
  const [quality, setQuality] = useState<VideoQuality>(1080);
  const [step, setStep] = useState<Step>({ name: "options" });
  /** "" là thư mục của dự án. */
  const [folder, setFolder] = useState("");
  const [folderError, setFolderError] = useState("");
  const [desktop, setDesktop] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const exportIdRef = useRef<string | null>(null);
  const project = getProject();
  const { scenes, portrait } = project;
  const missing = scenes.filter(needsVoice).length;
  const silent = scenes.filter((scene) => !scene.script.trim()).length;
  const filename = sanitizeFilename(project.name) || "video";
  const hasSubtitles = silent < scenes.length;

  useEffect(
    () => () => {
      controllerRef.current?.abort();
    },
    []
  );

  // Trình duyệt thường tự quyết định chỗ tải xuống, không chọn được thư mục.
  useEffect(() => {
    let current = true;
    desktopApi().then((api) => current && setDesktop(Boolean(api)));
    return () => {
      current = false;
    };
  }, []);

  const save = async (exportId: string) => {
    try {
      const path = await saveVideoExport(
        apiUrl,
        exportId,
        `${filename}.mp4`,
        project.id,
        folder
      );
      exportIdRef.current = null;
      setStep({ exportId, name: "done", path, saved: true });
    } catch (error) {
      setStep({
        error: errorText(error),
        exportId,
        name: "done",
        path: "",
        saved: false,
      });
    }
  };

  // Phụ đề nằm cạnh video và cùng tên thì trình phát tự nhận.
  const saveSubtitles = (path: string) => {
    const [, place = "", name = filename] =
      path.match(/^(.*)[\\/]([^\\/]+)\.mp4$/i) ?? [];
    downloadBlobAsFile(
      srtBlob(projectSrt(getProject().scenes)),
      `${name}.srt`,
      place
    );
  };

  const chooseFolder = async () => {
    const result = await (await desktopApi())?.choose_save_folder();
    if (result?.folder) {
      setFolder(result.folder);
    }
    setFolderError(result?.error ? tServer(result.error) : "");
  };

  const target = desktop && (
    <div className="video-field">
      {t("Lưu vào")}
      <div className="video-target">
        <span title={folder || undefined}>
          <FolderOpen aria-hidden="true" size={16} />
          <b>{folder || t("Thư mục dự án")}</b>
        </span>
        <button className="video-outline" onClick={chooseFolder} type="button">
          {t("Chọn thư mục…")}
        </button>
      </div>
      {folder && (
        <button
          className="video-outline video-wide video-minor"
          onClick={() => setFolder("")}
          type="button"
        >
          {t("Dùng lại thư mục dự án")}
        </button>
      )}
      {folderError && (
        <p className="video-error" role="alert">
          {folderError}
        </p>
      )}
    </div>
  );

  const start = async () => {
    const controller = new AbortController();
    controllerRef.current = controller;
    const { signal } = controller;
    const show = (label: string, fraction: number) =>
      setStep({ fraction, label, name: "running" });
    try {
      show(t("Đang chuẩn bị..."), 0);
      await generateMissing(signal, (done, total) =>
        show(t("Tạo giọng {0} / {1}", done + 1, total), done / total)
      );
      signal.throwIfAborted();
      const exportId = await exportVideo({
        apiUrl,
        onProgress: (fraction) =>
          show(
            t("Ghép hình và tiếng: {0}%", Math.round(fraction * 100)),
            fraction
          ),
        project: getProject(),
        quality,
        signal,
      });
      exportIdRef.current = exportId;
      await save(exportId);
    } catch (error) {
      setStep({
        error: signal.aborted ? undefined : errorText(error),
        name: "options",
      });
    } finally {
      controllerRef.current = null;
    }
  };

  const close = () => {
    if (exportIdRef.current) {
      discardVideoExport(apiUrl, exportIdRef.current);
    }
    onClose();
  };

  if (step.name === "running") {
    return (
      <VideoDialog title={t("Đang xuất video")}>
        <p role="status">{step.label}</p>
        <div className="video-progress">
          <b style={{ width: `${step.fraction * 100}%` }} />
        </div>
        <p className="video-note">
          {t("Bấm Dừng thì các cảnh đã tạo giọng vẫn được giữ lại.")}
        </p>
        <div className="video-dialog-actions">
          <button
            className="video-outline"
            onClick={() => controllerRef.current?.abort()}
            type="button"
          >
            {t("Dừng")}
          </button>
        </div>
      </VideoDialog>
    );
  }

  if (step.name === "done") {
    return (
      <VideoDialog onClose={close} title={t("Xuất video")}>
        <p className="video-done" role="status">
          <CheckCircle2 size={20} />
          {step.saved ? t("Đã lưu video.") : t("Video đã xong, chưa lưu.")}
        </p>
        {step.error && (
          <p className="video-error" role="alert">
            {step.error}
          </p>
        )}
        {step.path && <p className="video-note video-path">{step.path}</p>}
        {!step.saved && target}
        <div className="video-dialog-actions">
          {step.path && (
            <button
              className="video-outline"
              onClick={async () =>
                (await desktopApi())?.open_saved(step.path, true)
              }
              type="button"
            >
              <FolderOpen size={16} /> {t("Mở thư mục")}
            </button>
          )}
          {hasSubtitles && (
            <button
              className="video-outline"
              onClick={() => saveSubtitles(step.path)}
              type="button"
            >
              <Download size={16} /> {t("Tải phụ đề SRT")}
            </button>
          )}
          {step.saved ? (
            <button className="studio-primary" onClick={close} type="button">
              {t("Xong")}
            </button>
          ) : (
            <button
              className="studio-primary"
              onClick={() => save(step.exportId)}
              type="button"
            >
              <Download size={16} /> {t("Lưu video")}
            </button>
          )}
        </div>
      </VideoDialog>
    );
  }

  const sizeLabel = (value: VideoQuality) => {
    const { width, height } = videoSize(portrait, value);
    return `${width} × ${height}`;
  };
  return (
    <VideoDialog onClose={close} title={t("Xuất video")}>
      <p>
        <strong>{project.name}</strong>
        <br />
        {portrait ? t("Dọc 9:16") : t("Ngang 16:9")} ·{" "}
        {t("{0} cảnh", scenes.length)} ·{" "}
        {formatClock(buildTimeline(scenes).total)} · MP4
      </p>
      <label className="video-field">
        {t("Độ phân giải")}
        <select
          onChange={(event) =>
            setQuality(event.target.value === "720" ? 720 : 1080)
          }
          value={quality}
        >
          <option value={1080}>Full HD · {sizeLabel(1080)}</option>
          <option value={720}>HD · {sizeLabel(720)}</option>
        </select>
      </label>
      {target}
      <ul className="video-summary">
        <li>
          {project.captions
            ? t("Phụ đề trên video: bật")
            : t("Phụ đề trên video: tắt")}
        </li>
        {silent > 0 && (
          <li>{t("{0} cảnh không có lời thuyết minh", silent)}</li>
        )}
        <li>
          {missing > 0
            ? t("{0} cảnh sẽ được tạo giọng trước khi ghép video", missing)
            : t("Mọi lời thuyết minh đã có giọng")}
        </li>
      </ul>
      {step.error && (
        <p className="video-error" role="alert">
          {step.error}
        </p>
      )}
      <div className="video-dialog-actions">
        <button className="video-outline" onClick={close} type="button">
          {t("Quay lại")}
        </button>
        <button className="studio-primary" onClick={start} type="button">
          {t("Xuất MP4")}
        </button>
      </div>
    </VideoDialog>
  );
};
