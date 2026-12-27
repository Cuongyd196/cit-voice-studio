import { AudioLines, Loader2, Plus, Square } from "lucide-react";
import type React from "react";
import { memo, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { SceneCanvas } from "./SceneCanvas";
import { sceneName } from "./templates";
import {
  FRAME_RATE,
  formatClock,
  needsVoice,
  sceneFrames,
  type Timeline,
  type VoiceState,
  voiceState,
} from "./timeline";
import type { VideoProject } from "./types";

export const VOICE_LABEL: Record<VoiceState, string> = {
  missing: t("Chưa tạo giọng"),
  none: t("Cảnh này không có lời thuyết minh"),
  ready: t("Đã có giọng đọc"),
  stale: t("Lời hoặc giọng đã đổi, cần tạo lại"),
};

interface SceneStripProps {
  canGenerate: boolean;
  fileUrl: (file: string) => string;
  index: number;
  onAdd: () => void;
  onGenerateAll: () => void;
  onMove: (from: number, to: number) => void;
  onPick: (index: number) => void;
  onStop: () => void;
  project: VideoProject;
  timeline: Timeline;
  /** Id cảnh đang tạo giọng. */
  voicing: string | null;
}

export const SceneStrip: React.FC<SceneStripProps> = memo(
  ({
    canGenerate,
    fileUrl,
    index,
    onAdd,
    onGenerateAll,
    onMove,
    onPick,
    onStop,
    project,
    timeline,
    voicing,
  }) => {
    const { captions, portrait, scenes } = project;
    const [dragged, setDragged] = useState<number | null>(null);
    const listRef = useRef<HTMLUListElement | null>(null);
    const missing = scenes.filter(needsVoice).length;

    // biome-ignore lint/correctness/useExhaustiveDependencies: cuộn lại khi đổi cảnh hoặc đổi khung
    useEffect(() => {
      listRef.current
        ?.querySelector("[aria-current=true]")
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, [index, portrait, scenes.length]);

    return (
      <section aria-label={t("Danh sách cảnh")} className="video-strip">
        <div className="video-strip-heading">
          <h3>{t("Danh sách cảnh")}</h3>
          <span>
            {t("{0} cảnh", scenes.length)} · {formatClock(timeline.total)}
          </span>
        </div>
        <ul className="video-cards" ref={listRef}>
          {scenes.map((scene, i) => {
            const state = voiceState(scene);
            const name = sceneName(scene);
            return (
              <li
                data-dragged={dragged === i || undefined}
                draggable
                key={scene.id}
                onDragEnd={() => setDragged(null)}
                onDragOver={(event) => {
                  if (dragged !== null) {
                    event.preventDefault();
                  }
                }}
                onDragStart={(event) => {
                  setDragged(i);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", name);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragged !== null && dragged !== i) {
                    onMove(dragged, i);
                  }
                  setDragged(null);
                }}
              >
                <button
                  aria-current={i === index}
                  className="video-card"
                  onClick={() => onPick(i)}
                  title={t("{0} · Kéo để đổi vị trí", name)}
                  type="button"
                >
                  <span
                    className="video-thumb"
                    data-portrait={portrait || undefined}
                  >
                    <SceneCanvas
                      captions={captions}
                      imageUrl={scene.image ? fileUrl(scene.image) : null}
                      portrait={portrait}
                      scene={scene}
                      size="thumb"
                    />
                    {voicing === scene.id ? (
                      <Loader2 className="video-dot animate-spin" />
                    ) : (
                      state !== "none" && (
                        <i
                          aria-label={VOICE_LABEL[state]}
                          className="video-dot"
                          data-state={state}
                          role="img"
                          title={VOICE_LABEL[state]}
                        />
                      )
                    )}
                  </span>
                  <span className="video-card-name">
                    {String(i + 1).padStart(2, "0")}. {name}
                  </span>
                  <small>{formatClock(sceneFrames(scene) / FRAME_RATE)}</small>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="video-strip-actions">
          {voicing ? (
            <button className="video-chip" onClick={onStop} type="button">
              <Square size={14} /> {t("Dừng tạo giọng")}
            </button>
          ) : (
            missing > 0 && (
              <button
                className="video-chip"
                disabled={!canGenerate}
                onClick={onGenerateAll}
                title={t("Tạo giọng cho {0} cảnh chưa có giọng", missing)}
                type="button"
              >
                <AudioLines size={16} /> {t("Tạo giọng toàn bộ cảnh")}
              </button>
            )
          )}
          <button className="video-soft" onClick={onAdd} type="button">
            <Plus size={16} /> {t("Thêm cảnh")}
          </button>
        </div>
      </section>
    );
  }
);
