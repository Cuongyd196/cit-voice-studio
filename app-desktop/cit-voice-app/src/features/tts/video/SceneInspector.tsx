import {
  AudioLines,
  Captions,
  Ellipsis,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  TextAlignStart,
} from "lucide-react";
import type React from "react";
import { memo, useMemo, useRef, useState } from "react";
import { t, uiLocale } from "@/i18n";
import { LanguageSelect } from "../model-caps";
import type { VoiceOption } from "../types";
import { groupVoices, voiceOptionLabel } from "../voice-label";
import { ART_IDS } from "./artwork";
import { SceneCanvas } from "./SceneCanvas";
import { VOICE_LABEL } from "./SceneStrip";
import { newScene } from "./templates";
import { FRAME_RATE, formatClock, sceneFrames, voiceState } from "./timeline";
import type { ArtId, VideoScene } from "./types";

const MAX_SCRIPT = 3000;

const ART_NAME: Record<ArtId, string> = {
  clouds: t("Mây"),
  hills: t("Hồ và núi"),
  plain: t("Nền trơn"),
  rain: t("Mưa"),
  sunset: t("Hoàng hôn"),
  vapor: t("Nước bốc hơi"),
};
const ART_SCENES = ART_IDS.map((art) => newScene("", { art }));

interface SceneInspectorProps {
  canGenerate: boolean;
  captions: boolean;
  index: number;
  onCaptions: (on: boolean) => void;
  onChange: (id: string, change: Partial<VideoScene>) => void;
  onGenerate: (scene: VideoScene) => void;
  onImages: (files: File[]) => void;
  onMenu: () => void;
  onVoiceForAll: () => void;
  portrait: boolean;
  scene: VideoScene;
  sceneCount: number;
  uploading: boolean;
  voices: VoiceOption[];
  voicing: string | null;
}

const fillStyle = (value: number, min: number, max: number) =>
  ({
    "--fill": `${(100 * (value - min)) / (max - min)}%`,
  }) as React.CSSProperties;

export const SceneInspector: React.FC<SceneInspectorProps> = memo((props) => {
  const { index, onMenu, scene } = props;
  const [tab, setTab] = useState<"content" | "image">("content");
  return (
    <section aria-label={t("Chỉnh cảnh")} className="video-inspector">
      <div className="video-inspector-heading">
        <h3>{t("Cảnh {0}", String(index + 1).padStart(2, "0"))}</h3>
        <span className="video-badge">
          {formatClock(sceneFrames(scene) / FRAME_RATE)}
        </span>
        <span className="video-push" />
        <button
          aria-label={t("Thao tác với cảnh")}
          className="video-icon"
          onClick={onMenu}
          title={t("Thao tác với cảnh")}
          type="button"
        >
          <Ellipsis size={18} />
        </button>
      </div>
      <div className="video-tabs">
        <button
          aria-pressed={tab === "content"}
          onClick={() => setTab("content")}
          type="button"
        >
          <TextAlignStart size={16} /> {t("Nội dung")}
        </button>
        <button
          aria-pressed={tab === "image"}
          onClick={() => setTab("image")}
          type="button"
        >
          <ImageIcon size={16} /> {t("Hình ảnh")}
        </button>
      </div>
      {tab === "content" ? <ContentTab {...props} /> : <ImageTab {...props} />}
    </section>
  );
});

function VoiceSelect({
  onChange,
  scene,
  voices,
}: Pick<SceneInspectorProps, "onChange" | "scene" | "voices">) {
  const groups = useMemo(() => groupVoices(voices), [voices]);
  const known = voices.some((voice) => voice.id === scene.voiceId);
  return (
    <label className="video-field">
      {t("Giọng đọc")}
      <select
        onChange={(event) =>
          onChange(scene.id, { voiceId: event.target.value })
        }
        value={scene.voiceId}
      >
        {!known && (
          <option value={scene.voiceId}>
            {scene.voiceId
              ? t("{0} (mô hình đang chạy không có)", scene.voiceId)
              : t("Giọng mặc định")}
          </option>
        )}
        {groups.map((group) => (
          <optgroup key={group.label} label={group.label}>
            {group.voices.map((voice) => (
              <option key={voice.id} value={voice.id}>
                {voiceOptionLabel(voice)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function ContentTab({
  canGenerate,
  captions,
  onCaptions,
  onChange,
  onGenerate,
  onVoiceForAll,
  scene,
  sceneCount,
  voices,
  voicing,
}: SceneInspectorProps) {
  const state = voiceState(scene);
  return (
    <div className="video-fields">
      <label className="video-field">
        {t("Tiêu đề cảnh")}
        <input
          maxLength={90}
          onChange={(event) =>
            onChange(scene.id, { title: event.target.value })
          }
          type="text"
          value={scene.title}
        />
      </label>
      <label className="video-field">
        <span className="video-field-row">
          {t("Lời thuyết minh")}
          <small>
            {scene.script.length} / {MAX_SCRIPT}
          </small>
        </span>
        <textarea
          maxLength={MAX_SCRIPT}
          onChange={(event) =>
            onChange(scene.id, { script: event.target.value })
          }
          rows={4}
          value={scene.script}
        />
      </label>
      {state === "none" ? (
        <label className="video-field">
          <span className="video-field-row">
            {t("Thời gian hiện cảnh")}
            <output>{t("{0} giây", scene.hold)}</output>
          </span>
          <input
            max={60}
            min={1}
            onChange={(event) =>
              onChange(scene.id, { hold: Number(event.target.value) })
            }
            style={fillStyle(scene.hold, 1, 60)}
            type="range"
            value={scene.hold}
          />
        </label>
      ) : (
        <>
          <LanguageSelect />
          <VoiceSelect onChange={onChange} scene={scene} voices={voices} />
          <label className="video-field">
            <span className="video-field-row">
              {t("Tốc độ đọc")}
              <output>
                {scene.speed.toLocaleString(uiLocale, {
                  minimumFractionDigits: 1,
                })}
                ×
              </output>
            </span>
            <input
              max={1.5}
              min={0.7}
              onChange={(event) =>
                onChange(scene.id, { speed: Number(event.target.value) })
              }
              step={0.05}
              style={fillStyle(scene.speed, 0.7, 1.5)}
              type="range"
              value={scene.speed}
            />
          </label>
          {sceneCount > 1 && (
            <button
              className="video-link"
              onClick={onVoiceForAll}
              type="button"
            >
              {t("Dùng giọng và tốc độ này cho mọi cảnh")}
            </button>
          )}
          <button
            className="video-soft video-wide"
            disabled={!canGenerate || voicing !== null}
            onClick={() => onGenerate(scene)}
            type="button"
          >
            {voicing === scene.id ? (
              <Loader2 className="animate-spin" size={16} />
            ) : (
              <AudioLines size={16} />
            )}
            {voicing === scene.id
              ? t("Đang tạo giọng...")
              : state === "missing"
                ? t("Tạo giọng cho cảnh")
                : t("Tạo lại giọng cho cảnh")}
          </button>
        </>
      )}
      <p className="video-voice-state" role="status">
        <i className="video-dot" data-state={state} />
        {VOICE_LABEL[state]}
      </p>
      <label className="video-switch-row">
        <Captions size={17} />
        {t("Phụ đề trên video")}
        <input
          checked={captions}
          className="studio-switch"
          onChange={(event) => onCaptions(event.target.checked)}
          type="checkbox"
        />
      </label>
    </div>
  );
}

function ImageTab({
  onChange,
  onImages,
  portrait,
  scene,
  uploading,
}: SceneInspectorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div className="video-fields">
      <label className="video-field">
        {t("Dòng mô tả")}
        <input
          maxLength={120}
          onChange={(event) => onChange(scene.id, { desc: event.target.value })}
          type="text"
          value={scene.desc}
        />
      </label>
      <label className="video-field">
        {t("Nhãn trên tiêu đề")}
        <input
          maxLength={40}
          onChange={(event) => onChange(scene.id, { tag: event.target.value })}
          type="text"
          value={scene.tag}
        />
      </label>
      <p className="video-label">{t("Hình minh họa")}</p>
      <div className="video-gallery" data-portrait={portrait || undefined}>
        {ART_SCENES.map((item) => (
          <button
            aria-label={ART_NAME[item.art]}
            aria-pressed={!scene.image && scene.art === item.art}
            key={item.art}
            onClick={() =>
              onChange(scene.id, { art: item.art, image: undefined })
            }
            title={ART_NAME[item.art]}
            type="button"
          >
            <SceneCanvas
              imageUrl={null}
              portrait={portrait}
              scene={item}
              size="thumb"
            />
          </button>
        ))}
      </div>
      <button
        className="video-outline video-wide"
        disabled={uploading}
        onClick={() => inputRef.current?.click()}
        type="button"
      >
        {uploading ? (
          <Loader2 className="animate-spin" size={16} />
        ) : (
          <ImagePlus size={16} />
        )}
        {uploading ? t("Đang thêm ảnh...") : t("Chọn ảnh từ máy")}
      </button>
      <input
        accept="image/png,image/jpeg,image/webp"
        hidden
        multiple
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length > 0) {
            onImages(files);
          }
        }}
        ref={inputRef}
        type="file"
      />
      <p className="video-note">
        {t(
          "Ảnh được giữ nguyên tỷ lệ. Chọn nhiều ảnh thì mỗi ảnh tiếp theo thành một cảnh mới."
        )}
      </p>
    </div>
  );
}
