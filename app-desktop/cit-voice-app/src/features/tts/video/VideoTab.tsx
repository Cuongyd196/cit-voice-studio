import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Loader2,
  Pencil,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import { mediaDuration } from "../audio-engine";
import type { VoiceOption } from "../types";
import { ExportDialog } from "./ExportDialog";
import { withImage } from "./layouts";
import { DEFAULT_MUSIC_VOLUME } from "./music";
import {
  type NewProjectChoice,
  NewProjectForm,
  OpenProjectDialog,
} from "./ProjectDialogs";
import { clearScriptDraft } from "./ScriptDialog";
import { SceneInspector } from "./SceneInspector";
import { SceneStrip } from "./SceneStrip";
import {
  newScene,
  newSceneId,
  projectFromScript,
  projectFromTemplate,
  templatePictures,
} from "./templates";
import { buildTimeline, needsVoice, voiceKey } from "./timeline";
import type { VideoMusic, VideoProject, VideoScene } from "./types";
import { useVideoProject } from "./use-video-project";
import { VideoDialog } from "./VideoDialog";
import { VideoViewer } from "./VideoViewer";
import {
  createSceneVoice,
  createVideoProject,
  deleteVideoProject,
  listVideoProjects,
  openVideoFolder,
  openVideoProject,
  uploadVideoImage,
  uploadVideoMusic,
  videoFileUrl,
} from "./video-api";

interface VideoTabProps {
  active: boolean;
  apiUrl: string;
  connected: boolean;
  defaultVoiceId: string;
  voices: VoiceOption[];
}

type DialogName = "new" | "open" | "rename" | "scene" | "export";

const MAX_MUSIC_MINUTES = 10;

/** Báo ngay lúc chọn nếu file không phát được hoặc quá dài: lúc xuất, cả bản nhạc
 *  được giải nén vào RAM, 10 phút đã là khoảng 230 MB. */
async function checkMusic(file: File): Promise<void> {
  const seconds = await mediaDuration(file);
  if (seconds === null) {
    throw new Error(t("Không đọc được file nhạc này. Hãy thử file MP3 khác."));
  }
  if (seconds > MAX_MUSIC_MINUTES * 60) {
    throw new Error(
      t(
        "Nhạc nền dài tối đa {0} phút. Nhạc tự lặp lại nên chỉ cần một đoạn ngắn.",
        MAX_MUSIC_MINUTES
      )
    );
  }
}

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const VideoTab: React.FC<VideoTabProps> = ({
  active,
  apiUrl,
  connected,
  defaultVoiceId,
  voices,
}) => {
  const [error, setError] = useState("");
  const showError = useCallback(
    (reason: unknown) => setError(errorText(reason)),
    []
  );
  const { flush, load, project, projectRef, saveState, update } =
    useVideoProject(apiUrl, showError);
  const [ready, setReady] = useState(false);
  const [index, setIndex] = useState(0);
  const [jump, setJump] = useState(0);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [tryout, setTryout] = useState<{ seconds: number } | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voicing, setVoicing] = useState<string | null>(null);
  const voiceAbort = useRef<AbortController | null>(null);

  const projectId = project?.id ?? "";
  const fileUrl = useCallback(
    (file: string) => videoFileUrl(apiUrl, projectId, file),
    [apiUrl, projectId]
  );
  const scenes = project?.scenes;
  const timeline = useMemo(() => buildTimeline(scenes ?? []), [scenes]);
  const closeDialog = useCallback(() => setDialog(null), []);

  const pick = useCallback((next: number) => {
    setIndex(next);
    setJump((value) => value + 1);
  }, []);

  const show = useCallback(
    (next: VideoProject | null) => {
      voiceAbort.current?.abort();
      load(next);
      setError("");
      setDialog(null);
      pick(0);
    },
    [load, pick]
  );

  // Lần đầu mở menu: mở lại dự án sửa gần nhất.
  useEffect(() => {
    if (!(active && connected) || ready) {
      return;
    }
    let current = true;
    const openLatest = async () => {
      try {
        const [latest] = await listVideoProjects(apiUrl);
        const found = latest ? await openVideoProject(apiUrl, latest.id) : null;
        if (current) {
          show(found);
        }
      } catch (reason) {
        if (current) {
          showError(reason);
        }
      } finally {
        if (current) {
          setReady(true);
        }
      }
    };
    openLatest();
    return () => {
      current = false;
    };
  }, [active, apiUrl, connected, ready, show, showError]);

  useEffect(() => () => voiceAbort.current?.abort(), []);

  const createProject = async (choice: NewProjectChoice) => {
    setBusy(true);
    setError("");
    try {
      if (!(await flush())) {
        closeDialog();
        return;
      }
      if (choice.template || choice.script) {
        // Có đủ ảnh rồi mới tạo dự án: lỗi giữa chừng không để lại dự án thiếu ảnh.
        const pictures = choice.template
          ? await templatePictures(choice.template)
          : choice.images;
        const made = await createVideoProject(
          apiUrl,
          choice.template
            ? projectFromTemplate(choice.template, defaultVoiceId)
            : projectFromScript(
                choice.script,
                pictures.map(Boolean),
                defaultVoiceId
              )
        );
        const images: (string | null)[] = [];
        try {
          // Lần lượt từng ảnh: máy chủ giữ trọn ảnh trong RAM lúc nhận.
          for (const picture of pictures) {
            images.push(
              picture && (await uploadVideoImage(apiUrl, made.id, picture))
            );
          }
        } catch (reason) {
          await deleteVideoProject(apiUrl, made.id).catch(() => undefined);
          throw reason;
        }
        if (choice.script) {
          clearScriptDraft();
        }
        show(made);
        if (images.some(Boolean)) {
          update((current) => ({
            ...current,
            scenes: current.scenes.map((scene, i) => ({
              ...scene,
              image: images[i] ?? undefined,
            })),
          }));
        }
        return;
      }
      const draft = projectFromTemplate("blank", defaultVoiceId);
      const created = await createVideoProject(apiUrl, {
        ...draft,
        name: t("Video từ ảnh"),
      });
      const imported: VideoScene[] = [];
      let failure: unknown = null;
      for (const [i, image] of choice.images.entries()) {
        try {
          imported.push(
            newScene(defaultVoiceId, {
              image: await uploadVideoImage(apiUrl, created.id, image),
              label: t("Trang {0}", i + 1),
              layout: "full",
            })
          );
        } catch (reason) {
          failure = new Error(`${image.name}: ${errorText(reason)}`);
        }
      }
      show(created);
      if (imported.length > 0) {
        update((current) => ({ ...current, scenes: imported }));
      }
      if (failure) {
        showError(failure);
      }
    } catch (reason) {
      showError(reason);
    } finally {
      setBusy(false);
    }
  };

  const openProject = async (id: string) => {
    if (id === projectRef.current?.id) {
      closeDialog();
      return;
    }
    try {
      if (!(await flush())) {
        closeDialog();
        return;
      }
      show(await openVideoProject(apiUrl, id));
    } catch (reason) {
      closeDialog();
      showError(reason);
    }
  };

  const setScenes = useCallback(
    (change: (list: VideoScene[]) => VideoScene[]) =>
      update((current) => ({ ...current, scenes: change(current.scenes) })),
    [update]
  );
  const changeScene = useCallback(
    (id: string, change: Partial<VideoScene>) =>
      setScenes((list) =>
        list.map((scene) => (scene.id === id ? { ...scene, ...change } : scene))
      ),
    [setScenes]
  );
  const setCaptions = useCallback(
    (captions: boolean) => update((current) => ({ ...current, captions })),
    [update]
  );
  const setPortrait = useCallback(
    (portrait: boolean) => update((current) => ({ ...current, portrait })),
    [update]
  );
  const moveScene = useCallback(
    (from: number, to: number) => {
      setScenes((list) => {
        const next = [...list];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        return next;
      });
      pick(to);
    },
    [pick, setScenes]
  );
  const insertAfter = useCallback(
    (at: number, added: VideoScene) => {
      setScenes((list) => [
        ...list.slice(0, at + 1),
        added,
        ...list.slice(at + 1),
      ]);
      pick(at + 1);
    },
    [pick, setScenes]
  );
  const addScene = useCallback(() => {
    const scene = projectRef.current?.scenes[index];
    if (scene) {
      insertAfter(
        index,
        newScene(scene.voiceId, {
          background: scene.background,
          speed: scene.speed,
          tag: scene.tag,
          title: t("Cảnh mới"),
          transition: scene.transition,
        })
      );
    }
  }, [index, insertAfter, projectRef]);
  const removeScene = () => {
    // biome-ignore lint/suspicious/noAlert: xoá cảnh là mất lời giảng đã soạn
    if (!window.confirm(t("Xóa cảnh này?"))) {
      return;
    }
    setScenes((list) => list.filter((_, i) => i !== index));
    pick(Math.max(0, Math.min(index, (scenes?.length ?? 1) - 2)));
  };

  const addImages = useCallback(
    async (files: File[]) => {
      const current = projectRef.current;
      const scene = current?.scenes[index];
      if (!(current && scene)) {
        return;
      }
      setBusy(true);
      setError("");
      try {
        let after = scene.id;
        for (const [i, file] of files.entries()) {
          const image = await uploadVideoImage(apiUrl, current.id, file);
          if (projectRef.current?.id !== current.id) {
            return;
          }
          if (i === 0) {
            changeScene(scene.id, withImage(scene, image));
            continue;
          }
          const added = newScene(scene.voiceId, {
            background: scene.background,
            image,
            label: file.name.replace(/\.[^.]+$/, ""),
            layout: "full",
            motion: scene.motion,
            speed: scene.speed,
            transition: scene.transition,
          });
          const previous = after;
          setScenes((list) =>
            list.flatMap((item) =>
              item.id === previous ? [item, added] : [item]
            )
          );
          after = added.id;
        }
      } catch (reason) {
        showError(reason);
      } finally {
        setBusy(false);
      }
    },
    [apiUrl, changeScene, index, projectRef, setScenes, showError]
  );

  const voiceScene = useCallback(
    async (id: string, signal: AbortSignal) => {
      const current = projectRef.current;
      const scene = current?.scenes.find((item) => item.id === id);
      if (!(current && scene?.script.trim())) {
        return;
      }
      setVoicing(id);
      try {
        const voice = await createSceneVoice(apiUrl, current.id, scene, signal);
        if (projectRef.current?.id === current.id) {
          changeScene(id, { voice: { ...voice, key: voiceKey(scene) } });
        }
      } catch (reason) {
        if (signal.aborted) {
          throw reason;
        }
        const position =
          (projectRef.current?.scenes.findIndex((item) => item.id === id) ??
            0) + 1;
        throw new Error(t("Cảnh {0}: {1}", position, errorText(reason)));
      } finally {
        setVoicing(null);
      }
    },
    [apiUrl, changeScene, projectRef]
  );

  const generateMissing = useCallback(
    async (
      signal: AbortSignal,
      onStep?: (done: number, total: number) => void
    ) => {
      const todo = (projectRef.current?.scenes ?? [])
        .filter(needsVoice)
        .map((scene) => scene.id);
      for (const [done, id] of todo.entries()) {
        signal.throwIfAborted();
        onStep?.(done, todo.length);
        await voiceScene(id, signal);
      }
    },
    [projectRef, voiceScene]
  );

  const runVoices = useCallback(
    async (work: (signal: AbortSignal) => Promise<void>) => {
      const controller = new AbortController();
      voiceAbort.current = controller;
      setError("");
      try {
        await work(controller.signal);
      } catch (reason) {
        if (!controller.signal.aborted) {
          showError(reason);
        }
      }
    },
    [showError]
  );
  const generateAll = useCallback(
    () => runVoices((signal) => generateMissing(signal)),
    [generateMissing, runVoices]
  );
  const generateOne = useCallback(
    (scene: VideoScene) => runVoices((signal) => voiceScene(scene.id, signal)),
    [runVoices, voiceScene]
  );
  const stopVoices = useCallback(() => voiceAbort.current?.abort(), []);

  /** Chép các mục này của cảnh đang chọn sang mọi cảnh. */
  const copyToAll = useCallback(
    (...fields: (keyof VideoScene)[]) => {
      const source = projectRef.current?.scenes[index];
      if (source) {
        const copied = Object.fromEntries(
          fields.map((field) => [field, source[field]])
        );
        setScenes((list) => list.map((scene) => ({ ...scene, ...copied })));
      }
    },
    [index, projectRef, setScenes]
  );

  const setMusic = useCallback(
    (music: VideoMusic | null) => update((current) => ({ ...current, music })),
    [update]
  );
  const addMusic = useCallback(
    async (file: File) => {
      const current = projectRef.current;
      if (!current) {
        return;
      }
      setBusy(true);
      setError("");
      try {
        await checkMusic(file);
        const stored = await uploadVideoMusic(apiUrl, current.id, file);
        if (projectRef.current?.id === current.id) {
          setMusic({
            file: stored,
            name: file.name,
            volume: projectRef.current.music?.volume ?? DEFAULT_MUSIC_VOLUME,
          });
        }
      } catch (reason) {
        showError(reason);
      } finally {
        setBusy(false);
      }
    },
    [apiUrl, projectRef, setMusic, showError]
  );
  const tryEffect = useCallback(
    (seconds: number) => setTryout({ seconds }),
    []
  );

  const openSceneMenu = useCallback(() => setDialog("scene"), []);
  const errorBar = error && (
    <div className="video-notice" role="alert">
      <AlertCircle size={16} />
      <span>{error}</span>
      <button
        aria-label={t("Đóng")}
        className="video-icon"
        onClick={() => setError("")}
        type="button"
      >
        <X size={15} />
      </button>
    </div>
  );
  const openDialog = dialog === "open" && (
    <OpenProjectDialog
      apiUrl={apiUrl}
      currentId={project?.id ?? null}
      onClose={closeDialog}
      onDeleted={(id) => {
        if (id === projectRef.current?.id) {
          voiceAbort.current?.abort();
          load(null);
        }
      }}
      onOpen={openProject}
    />
  );

  if (!project) {
    return (
      <div className="video-tab video-start">
        {errorBar}
        {ready ? (
          <section className="video-start-card">
            <h2>{t("Tạo dự án video")}</h2>
            <p>
              {t(
                "Ghép ảnh với giọng đọc thành video MP4, khung ngang 16:9 hoặc dọc 9:16."
              )}
            </p>
            <NewProjectForm
              busy={busy}
              error={error}
              onCreate={createProject}
            />
          </section>
        ) : (
          <Loader2 className="animate-spin" size={24} />
        )}
        {openDialog}
      </div>
    );
  }

  // Dự án vừa đổi thì index có thể còn trỏ quá số cảnh trong một lượt vẽ.
  const at = Math.min(index, project.scenes.length - 1);
  const scene = project.scenes[at];
  const previousImage = project.scenes[at - 1]?.image;
  const canGenerate = connected && voicing === null;

  return (
    <div
      className="video-tab"
      data-expanded={expanded || undefined}
      data-portrait={project.portrait || undefined}
    >
      <div className="video-top">
        <h2>{t("Tạo Video")}</h2>
        <button
          className="video-name"
          onClick={() => setDialog("rename")}
          title={t("Đổi tên dự án")}
          type="button"
        >
          <span>{project.name}</span>
          <Pencil size={14} />
        </button>
        <span className="video-save-state" data-state={saveState} role="status">
          {saveState === "saved" && <CheckCircle2 size={14} />}
          {saveState === "saved"
            ? t("Đã lưu")
            : saveState === "saving"
              ? t("Đang lưu...")
              : t("Chưa lưu được")}
        </span>
        <span className="video-push" />
        <button
          className="video-outline"
          onClick={() => openVideoFolder(apiUrl, project.id).catch(showError)}
          title={t("Mở thư mục chứa ảnh, giọng và video đã xuất của dự án")}
          type="button"
        >
          <FolderSearch size={16} /> <span>{t("Mở thư mục")}</span>
        </button>
        <button
          className="video-outline"
          onClick={() => setDialog("open")}
          title={t("Mở dự án")}
          type="button"
        >
          <FolderOpen size={16} /> <span>{t("Mở dự án")}</span>
        </button>
        <button
          className="video-outline"
          onClick={() => setDialog("new")}
          title={t("Dự án mới")}
          type="button"
        >
          <FolderPlus size={16} /> <span>{t("Dự án mới")}</span>
        </button>
        <button
          className="studio-primary"
          disabled={!canGenerate || busy}
          onClick={() => setDialog("export")}
          type="button"
        >
          <Upload size={16} /> {t("Xuất video")}
        </button>
      </div>
      {errorBar}
      <div className="video-work">
        <VideoViewer
          active={active && dialog === null}
          expanded={expanded}
          fileUrl={fileUrl}
          index={at}
          jump={jump}
          onCaptions={setCaptions}
          onExpand={setExpanded}
          onIndex={setIndex}
          onPick={pick}
          onPortrait={setPortrait}
          project={project}
          timeline={timeline}
          tryout={tryout}
        />
        <SceneInspector
          canGenerate={canGenerate}
          captions={project.captions}
          imageUrl={scene.image ? fileUrl(scene.image) : null}
          index={at}
          missing={project.scenes.filter(needsVoice).length}
          music={project.music ?? null}
          onAddMusic={addMusic}
          onCaptions={setCaptions}
          onChange={changeScene}
          onCopyToAll={copyToAll}
          onGenerate={generateOne}
          onGenerateAll={generateAll}
          onImages={addImages}
          onMenu={openSceneMenu}
          onMusic={setMusic}
          onStop={stopVoices}
          onTryEffect={tryEffect}
          portrait={project.portrait}
          previous={at > 0 ? project.scenes[at - 1] : null}
          previousUrl={previousImage ? fileUrl(previousImage) : null}
          scene={scene}
          sceneCount={project.scenes.length}
          uploading={busy}
          voices={voices}
          voicing={voicing}
        />
        <SceneStrip
          canGenerate={canGenerate}
          fileUrl={fileUrl}
          index={at}
          onAdd={addScene}
          onGenerateAll={generateAll}
          onMove={moveScene}
          onPick={pick}
          onStop={stopVoices}
          project={project}
          timeline={timeline}
          voicing={voicing}
        />
      </div>

      {openDialog}
      {dialog === "new" && (
        <VideoDialog onClose={closeDialog} title={t("Tạo dự án video")}>
          <NewProjectForm busy={busy} error={error} onCreate={createProject} />
        </VideoDialog>
      )}
      {dialog === "rename" && (
        <RenameDialog
          name={project.name}
          onClose={closeDialog}
          onRename={(name) => {
            update((current) => ({ ...current, name }));
            closeDialog();
          }}
        />
      )}
      {dialog === "scene" && (
        <VideoDialog
          onClose={closeDialog}
          title={t("Cảnh {0}", String(at + 1).padStart(2, "0"))}
        >
          <div className="video-menu">
            {[
              {
                icon: Copy,
                label: t("Nhân đôi cảnh"),
                run: () => insertAfter(at, { ...scene, id: newSceneId() }),
              },
              {
                disabled: at === 0,
                icon: ArrowLeft,
                label: t("Chuyển lên trước"),
                run: () => moveScene(at, at - 1),
              },
              {
                disabled: at === project.scenes.length - 1,
                icon: ArrowRight,
                label: t("Chuyển ra sau"),
                run: () => moveScene(at, at + 1),
              },
              {
                disabled: project.scenes.length === 1,
                icon: Trash2,
                label: t("Xóa cảnh"),
                run: removeScene,
              },
            ].map((item) => (
              <button
                className="video-outline"
                disabled={item.disabled}
                key={item.label}
                onClick={() => {
                  closeDialog();
                  item.run();
                }}
                type="button"
              >
                <item.icon size={16} /> {item.label}
              </button>
            ))}
          </div>
        </VideoDialog>
      )}
      {dialog === "export" && (
        <ExportDialog
          apiUrl={apiUrl}
          generateMissing={generateMissing}
          getProject={() => projectRef.current ?? project}
          onClose={closeDialog}
        />
      )}
    </div>
  );
};

const RenameDialog: React.FC<{
  name: string;
  onClose: () => void;
  onRename: (name: string) => void;
}> = ({ name, onClose, onRename }) => {
  const [value, setValue] = useState(name);
  const clean = value.trim();
  return (
    <VideoDialog onClose={onClose} title={t("Đổi tên dự án")}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (clean) {
            onRename(clean);
          }
        }}
      >
        <label className="video-field">
          {t("Tên dự án")}
          <input
            maxLength={100}
            onChange={(event) => setValue(event.target.value)}
            type="text"
            value={value}
          />
        </label>
        <div className="video-dialog-actions">
          <button className="studio-primary" disabled={!clean} type="submit">
            {t("Đổi tên")}
          </button>
        </div>
      </form>
    </VideoDialog>
  );
};
