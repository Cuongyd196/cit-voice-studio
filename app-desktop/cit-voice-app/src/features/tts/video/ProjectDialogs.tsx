import { FolderOpen, ImagePlus, Loader2, Trash2 } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { t, uiLocale } from "@/i18n";
import { SceneCanvas } from "./SceneCanvas";
import { TEMPLATES, type TemplateId } from "./templates";
import type { VideoProjectSummary } from "./types";
import { VideoDialog } from "./VideoDialog";
import { deleteVideoProject, listVideoProjects } from "./video-api";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export type NewProjectChoice =
  | { template: TemplateId }
  | { images: File[]; template?: undefined };

/** Các lựa chọn tạo dự án: dùng ở màn hình bắt đầu và hộp thoại "Dự án mới". */
export const NewProjectForm: React.FC<{
  busy: boolean;
  onCreate: (choice: NewProjectChoice) => void;
}> = ({ busy, onCreate }) => {
  const [choice, setChoice] = useState<NewProjectChoice>({
    template: "lesson",
  });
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
          <SceneCanvas
            imageUrl={null}
            portrait={false}
            scene={template.cover}
            size="thumb"
          />
          <span>
            {template.name}
            <small>{template.note}</small>
          </span>
        </button>
      ))}
      <button
        aria-pressed={images.length > 0}
        className="video-outline video-wide"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        type="button"
      >
        <ImagePlus size={17} /> {t("Nhập ảnh trang chiếu từ máy")}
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
          : t(
              "Mỗi ảnh PNG, JPG hoặc WebP thành một cảnh. Với PowerPoint, hãy lưu các trang thành ảnh trước."
            )}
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

export const OpenProjectDialog: React.FC<{
  apiUrl: string;
  currentId: string | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
  onOpen: (id: string) => void;
}> = ({ apiUrl, currentId, onClose, onDeleted, onOpen }) => {
  const [projects, setProjects] = useState<VideoProjectSummary[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    listVideoProjects(apiUrl)
      .then(setProjects)
      .catch((reason) => setError(errorText(reason)));
  }, [apiUrl]);

  const remove = async (project: VideoProjectSummary) => {
    if (
      // biome-ignore lint/suspicious/noAlert: xác nhận trước khi xoá hẳn khỏi ổ đĩa
      !window.confirm(
        t('Xóa dự án "{0}" cùng ảnh và giọng của nó?', project.name)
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
      <ul className="video-projects">
        {projects?.map((project) => (
          <li key={project.id}>
            <button
              aria-current={project.id === currentId}
              onClick={() => onOpen(project.id)}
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
                  })}
                </small>
              </span>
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
