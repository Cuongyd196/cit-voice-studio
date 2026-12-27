import {
  FileText,
  FolderOpen,
  FolderSearch,
  ImagePlus,
  Loader2,
  Search,
  Trash2,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { t, uiLocale } from "@/i18n";
import { formatBytes } from "../components/HistoryStorageNote";
import { SceneCanvas } from "./SceneCanvas";
import { type ScriptChoice, ScriptDialog } from "./ScriptDialog";
import { TEMPLATES, type TemplateId } from "./templates";
import type { VideoProjectSummary } from "./types";
import { VideoDialog } from "./VideoDialog";
import {
  deleteVideoProject,
  listVideoProjects,
  openVideoFolder,
} from "./video-api";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export type NewProjectChoice =
  | { script?: undefined; template: TemplateId }
  | { images: File[]; script?: undefined; template?: undefined }
  | (ScriptChoice & { template?: undefined });

/** Các lựa chọn tạo dự án: dùng ở màn hình bắt đầu và hộp thoại "Dự án mới". */
export const NewProjectForm: React.FC<{
  busy: boolean;
  /** Lỗi của lần tạo dự án vừa rồi, để hiện trong hộp thoại kịch bản. */
  error: string;
  onCreate: (choice: NewProjectChoice) => void;
}> = ({ busy, error, onCreate }) => {
  const [choice, setChoice] = useState<
    { template: TemplateId } | { images: File[]; template?: undefined }
  >({ template: "lesson" });
  const [scripting, setScripting] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const images = choice.template ? [] : choice.images;

  return (
    <div className="video-new">
      {TEMPLATES.map((template) => (
        <button
          aria-pressed={choice.template === template.id}
          className="video-choice"
          disabled={busy}
          key={template.id}
          onClick={() => setChoice({ template: template.id })}
          type="button"
        >
          <i className="video-choice-cover">
            <SceneCanvas
              imageUrl={template.picture}
              portrait={template.portrait}
              scene={template.cover}
              size="thumb"
            />
          </i>
          <span>
            {template.name}
            <small>{template.note}</small>
          </span>
        </button>
      ))}
      <button
        className="video-outline video-wide"
        disabled={busy}
        onClick={() => setScripting(true)}
        type="button"
      >
        <FileText size={17} /> {t("Nhập kịch bản, tự chia cảnh")}
      </button>
      {scripting && (
        <ScriptDialog
          busy={busy}
          error={error}
          onClose={() => setScripting(false)}
          onCreate={onCreate}
        />
      )}
      <button
        aria-pressed={images.length > 0}
        className="video-outline video-wide"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        type="button"
      >
        <ImagePlus size={17} /> {t("Nhập ảnh từ máy")}
      </button>
      <input
        accept="image/png,image/jpeg,image/webp"
        hidden
        multiple
        onChange={(event) => {
          const files = [...(event.target.files ?? [])].sort((a, b) =>
            a.name.localeCompare(b.name, uiLocale, { numeric: true })
          );
          event.target.value = "";
          if (files.length > 0) {
            setChoice({ images: files });
          }
        }}
        ref={inputRef}
        type="file"
      />
      <p className="video-note" role="status">
        {images.length > 0
          ? t(
              "{0} ảnh theo thứ tự tên tệp, bắt đầu bằng {1}.",
              images.length,
              images[0].name
            )
          : t("Chọn nhiều ảnh cùng lúc, mỗi ảnh thành một cảnh.")}
      </p>
      <div className="video-dialog-actions">
        <button
          className="studio-primary"
          disabled={busy}
          onClick={() => onCreate(choice)}
          type="button"
        >
          {busy && <Loader2 className="animate-spin" size={16} />}
          {images.length > 0
            ? t("Tạo {0} cảnh", images.length)
            : t("Tạo dự án")}
        </button>
      </div>
    </div>
  );
};

/** Ít dự án thì nhìn là thấy, chưa cần ô tìm. */
const SEARCH_FROM = 8;
const MEGABYTE = 1024 ** 2;

const sizeText = (bytes: number) =>
  bytes < MEGABYTE ? "< 1 MB" : formatBytes(bytes);

/** Bỏ dấu và chữ hoa: gõ "dia ly" vẫn tìm ra "Địa lý". */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\u0111/g, "d")
    .trim();

export const OpenProjectDialog: React.FC<{
  apiUrl: string;
  currentId: string | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
  onOpen: (id: string) => void;
}> = ({ apiUrl, currentId, onClose, onDeleted, onOpen }) => {
  const [projects, setProjects] = useState<VideoProjectSummary[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const searchable = (projects?.length ?? 0) >= SEARCH_FROM;
  const shown = searchable
    ? projects?.filter((project) => plain(project.name).includes(plain(query)))
    : projects;

  useEffect(() => {
    listVideoProjects(apiUrl)
      .then(setProjects)
      .catch((reason) => setError(errorText(reason)));
  }, [apiUrl]);

  const remove = async (project: VideoProjectSummary) => {
    if (
      // biome-ignore lint/suspicious/noAlert: xác nhận trước khi xoá hẳn khỏi ổ đĩa
      !window.confirm(
        project.videos > 0
          ? t(
              'Xóa dự án "{0}" cùng ảnh, giọng và {1} video đã xuất trong thư mục của nó?',
              project.name,
              project.videos
            )
          : t('Xóa dự án "{0}" cùng ảnh và giọng của nó?', project.name)
      )
    ) {
      return;
    }
    try {
      await deleteVideoProject(apiUrl, project.id);
      setProjects((list) =>
        (list ?? []).filter((item) => item.id !== project.id)
      );
      onDeleted(project.id);
    } catch (reason) {
      setError(errorText(reason));
    }
  };

  return (
    <VideoDialog onClose={onClose} title={t("Dự án video")}>
      {error && (
        <p className="video-error" role="alert">
          {error}
        </p>
      )}
      {!(projects || error) && (
        <Loader2 className="mx-auto my-6 animate-spin" size={20} />
      )}
      {projects?.length === 0 && (
        <p className="video-note">{t("Chưa có dự án nào.")}</p>
      )}
      {searchable && (
        <label className="video-search">
          <Search aria-hidden="true" size={16} />
          <input
            aria-label={t("Tìm dự án")}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Tìm theo tên dự án...")}
            type="search"
            value={query}
          />
        </label>
      )}
      {searchable && shown?.length === 0 && (
        <p className="video-note" role="status">
          {t("Không có dự án nào khớp.")}
        </p>
      )}
      <ul className="video-projects">
        {shown?.map((project) => (
          <li key={project.id}>
            <button
              aria-current={project.id === currentId}
              onClick={() => onOpen(project.id)}
              title={project.name}
              type="button"
            >
              <FolderOpen size={18} />
              <span>
                {project.name}
                <small>
                  {project.portrait ? "9:16" : "16:9"} ·{" "}
                  {t("{0} cảnh", project.scene_count)} ·{" "}
                  {new Date(project.updated_at).toLocaleString(uiLocale, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}{" "}
                  · {sizeText(project.bytes)}
                </small>
              </span>
              {project.id === currentId && (
                <b className="video-badge">{t("Đang mở")}</b>
              )}
            </button>
            <button
              aria-label={t("Mở thư mục dự án {0}", project.name)}
              className="video-icon"
              onClick={() =>
                openVideoFolder(apiUrl, project.id).catch((reason) =>
                  setError(errorText(reason))
                )
              }
              title={t("Mở thư mục")}
              type="button"
            >
              <FolderSearch size={16} />
            </button>
            <button
              aria-label={t("Xóa dự án {0}", project.name)}
              className="video-icon"
              onClick={() => remove(project)}
              title={t("Xóa dự án")}
              type="button"
            >
              <Trash2 size={16} />
            </button>
          </li>
        ))}
      </ul>
    </VideoDialog>
  );
};
