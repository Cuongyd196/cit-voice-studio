import {
  AudioLines,
  Captions,
  Ellipsis,
  Image as ImageIcon,
  ImagePlus,
  ListMusic,
  Loader2,
  Music,
  Pipette,
  Sparkles,
  Square,
  TextAlignStart,
  Trash2,
} from "lucide-react";
import type React from "react";
import { memo, useMemo, useRef, useState } from "react";
import { t, uiLocale } from "@/i18n";
import { LanguageSelect } from "../model-caps";
import type { VoiceOption } from "../types";
import { groupVoices, voiceOptionLabel } from "../voice-label";
import {
  MOTIONS,
  type MotionId,
  motionOf,
  TRANSITION_SECONDS,
  TRANSITIONS,
  type TransitionId,
  transitionOf,
} from "./effects";
import {
  DEFAULT_BACKGROUND,
  hasWords,
  inkOn,
  type LayoutId,
  layoutOf,
  layoutsFor,
  textShown,
} from "./layouts";
import { SceneCanvas } from "./SceneCanvas";
import { VOICE_LABEL } from "./SceneStrip";
import { FRAME_RATE, formatClock, sceneFrames, voiceState } from "./timeline";
import type { VideoMusic, VideoScene } from "./types";
import { MAX_SCRIPT } from "./video-script";

const BACKGROUNDS: [color: string, name: string][] = [
  ["#ffffff", t("Trắng")],
  [DEFAULT_BACKGROUND, t("Kem")],
  ["#fff0b8", t("Vàng nhạt")],
  ["#fde2d6", t("Hồng đào")],
  ["#dff1ea", t("Xanh bạc hà")],
  ["#dbeafe", t("Xanh da trời")],
  ["#0f766e", t("Xanh ngọc")],
  ["#1e3a5f", t("Xanh đậm")],
  ["#4c3a78", t("Tím")],
  ["#7c2d3e", t("Đỏ rượu")],
  ["#16212e", t("Than")],
];

const LAYOUT_NAME: Record<LayoutId, string> = {
  after: t("Ảnh bên phải"),
  band: t("Dải màu"),
  before: t("Ảnh bên trái"),
  card: t("Thẻ trắng"),
  center: t("Chữ ở giữa"),
  cover: t("Ảnh tràn khung"),
  full: t("Nguyên ảnh"),
  left: t("Chữ bên trái"),
  photo: t("Ảnh nghiêng"),
  split: t("Nửa khung"),
};
const layoutName = (layout: LayoutId, portrait: boolean) => {
  if (portrait && layout === "before") {
    return t("Ảnh ở trên");
  }
  return portrait && layout === "after" ? t("Ảnh ở dưới") : LAYOUT_NAME[layout];
};

const TRANSITION_NAME: Record<TransitionId, string> = {
  black: t("Qua màn đen"),
  fade: t("Mờ dần"),
  none: t("Không"),
  push: t("Đẩy ngang"),
  wipe: t("Quét ngang"),
  zoom: t("Phóng tới"),
};
const MOTION_NAME: Record<MotionId, string> = {
  in: t("Phóng to dần"),
  none: t("Đứng yên"),
  out: t("Thu nhỏ dần"),
};
/** Chỗ dừng của hình mẫu: đủ thấy cả hai cảnh, màn chưa tối hẳn. */
const sampleMix = (transition: TransitionId) =>
  ({ black: 0.3, none: 1 })[transition as string] ?? 0.42;

interface SceneInspectorProps {
  canGenerate: boolean;
  captions: boolean;
  /** Ảnh của cảnh đang chọn. */
  imageUrl: string | null;
  index: number;
  /** Số cảnh có lời mà chưa có giọng, hoặc giọng đã cũ. */
  missing: number;
  music: VideoMusic | null;
  onAddMusic: (file: File) => void;
  onCaptions: (on: boolean) => void;
  onChange: (id: string, change: Partial<VideoScene>) => void;
  /** Chép các mục này của cảnh đang chọn sang mọi cảnh. */
  onCopyToAll: (...fields: (keyof VideoScene)[]) => void;
  onGenerate: (scene: VideoScene) => void;
  onGenerateAll: () => void;
  onImages: (files: File[]) => void;
  onMenu: () => void;
  onMusic: (music: VideoMusic | null) => void;
  onStop: () => void;
  /** Chạy thử chừng đó giây đầu của cảnh trong khung xem. */
  onTryEffect: (seconds: number) => void;
  portrait: boolean;
  previous: VideoScene | null;
  previousUrl: string | null;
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
  const [tab, setTab] = useState<"content" | "image" | "effects">("content");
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
          <ImageIcon size={16} /> {t("Ảnh và bố cục")}
        </button>
        <button
          aria-pressed={tab === "effects"}
          onClick={() => setTab("effects")}
          type="button"
        >
          <Sparkles size={16} /> {t("Hiệu ứng")}
        </button>
      </div>
      {tab === "content" && <ContentTab {...props} />}
      {tab === "image" && <ImageTab {...props} />}
      {tab === "effects" && <EffectsTab {...props} />}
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
  onCopyToAll,
  missing,
  onGenerate,
  onGenerateAll,
  onStop,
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
              className="video-outline video-wide video-minor"
              onClick={() => onCopyToAll("voiceId", "speed")}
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
          {voicing === null
            ? missing > 0 &&
              sceneCount > 1 && (
                <button
                  className="video-outline video-wide"
                  disabled={!canGenerate}
                  onClick={onGenerateAll}
                  title={t("Tạo giọng cho {0} cảnh chưa có giọng", missing)}
                  type="button"
                >
                  <ListMusic size={16} /> {t("Tạo giọng toàn bộ cảnh")}
                </button>
              )
            : sceneCount > 1 && (
                <button
                  className="video-outline video-wide"
                  onClick={onStop}
                  type="button"
                >
                  <Square size={14} /> {t("Dừng tạo giọng")}
                </button>
              )}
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
  captions,
  imageUrl,
  onChange,
  onCopyToAll,
  onImages,
  portrait,
  scene,
  sceneCount,
  uploading,
}: SceneInspectorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const current = layoutOf(scene);
  // Mỗi ô là chính cảnh này vẽ theo bố cục đó, với ảnh và chữ thật.
  const samples = useMemo(
    () =>
      layoutsFor(Boolean(scene.image)).map((layout) =>
        // Đổi bố cục thì chữ hiện hay ẩn theo mặc định của bố cục mới.
        layout === current ? scene : { ...scene, layout, showText: undefined }
      ),
    [current, scene]
  );
  const custom = !BACKGROUNDS.some(([color]) => color === scene.background);
  return (
    <div className="video-fields">
      <div className="video-image-actions">
        <button
          className="video-outline"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          type="button"
        >
          {uploading ? (
            <Loader2 className="animate-spin" size={16} />
          ) : (
            <ImagePlus size={16} />
          )}
          {uploading
            ? t("Đang thêm ảnh...")
            : scene.image
              ? t("Đổi ảnh")
              : t("Thêm ảnh cho cảnh này")}
        </button>
        {scene.image && (
          <button
            className="video-outline"
            disabled={uploading}
            onClick={() => onChange(scene.id, { image: undefined })}
            type="button"
          >
            <Trash2 size={16} /> {t("Bỏ ảnh")}
          </button>
        )}
      </div>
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
      {scene.imageHint && !scene.image && (
        <p className="video-note">{t("Gợi ý ảnh: {0}", scene.imageHint)}</p>
      )}
      <p className="video-note">
        {scene.image
          ? t("Chọn nhiều ảnh thì mỗi ảnh tiếp theo thành một cảnh mới.")
          : t("Có ảnh thì chọn được thêm các bố cục ghép ảnh với chữ.")}
      </p>

      <p className="video-label">{t("Bố cục")}</p>
      <div className="video-gallery" data-portrait={portrait || undefined}>
        {samples.map((sample) => (
          <button
            aria-pressed={sample === scene}
            key={layoutOf(sample)}
            onClick={() =>
              onChange(scene.id, {
                layout: layoutOf(sample),
                showText: sample.showText,
              })
            }
            type="button"
          >
            <SceneCanvas
              captions={captions}
              imageUrl={imageUrl}
              portrait={portrait}
              scene={sample}
              size="thumb"
            />
            <span>{layoutName(layoutOf(sample), portrait)}</span>
          </button>
        ))}
      </div>

      {scene.image && hasWords(scene) && (
        <>
          <label className="video-switch-row">
            <TextAlignStart size={17} />
            {t("Hiện chữ trên cảnh")}
            <input
              checked={textShown(scene)}
              className="studio-switch"
              onChange={(event) =>
                onChange(scene.id, { showText: event.target.checked })
              }
              type="checkbox"
            />
          </label>
          {current === "full" && (
            <p className="video-note">
              {textShown(scene)
                ? t(
                    "Chữ đang nằm đè lên ảnh. Muốn chữ nằm cạnh ảnh, hãy chọn bố cục khác."
                  )
                : t(
                    "Bố cục Nguyên ảnh chỉ hiện ảnh. Muốn có cả chữ, hãy chọn bố cục khác."
                  )}
            </p>
          )}
        </>
      )}

      <p className="video-label">{t("Màu nền")}</p>
      <div className="video-swatches">
        {BACKGROUNDS.map(([color, name]) => (
          <button
            aria-label={name}
            aria-pressed={scene.background === color}
            key={color}
            onClick={() => onChange(scene.id, { background: color })}
            style={{ background: color }}
            title={name}
            type="button"
          />
        ))}
        <label
          data-active={custom || undefined}
          style={
            custom
              ? {
                  background: scene.background,
                  color: inkOn(scene.background),
                }
              : undefined
          }
          title={t("Màu khác")}
        >
          <Pipette size={15} />
          <input
            aria-label={t("Màu khác")}
            onChange={(event) =>
              onChange(scene.id, { background: event.target.value })
            }
            type="color"
            value={scene.background}
          />
        </label>
      </div>
      {sceneCount > 1 && (
        <button
          className="video-outline video-wide video-minor"
          onClick={() => onCopyToAll("background")}
          type="button"
        >
          {t("Dùng màu nền này cho mọi cảnh")}
        </button>
      )}

      <label className="video-field">
        {t("Dòng mô tả")}
        <textarea
          maxLength={300}
          onChange={(event) => onChange(scene.id, { desc: event.target.value })}
          placeholder={t("Nhấn Enter để xuống dòng")}
          rows={4}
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
    </div>
  );
}

function EffectsTab(props: SceneInspectorProps) {
  const {
    captions,
    imageUrl,
    onChange,
    onCopyToAll,
    onTryEffect,
    portrait,
    previous,
    previousUrl,
    scene,
    sceneCount,
  } = props;
  const samples = useMemo(
    () => TRANSITIONS.map((transition) => ({ ...scene, transition })),
    [scene]
  );
  const motion = motionOf(scene);
  return (
    <div className="video-fields">
      <p className="video-label">{t("Chuyển từ cảnh trước")}</p>
      {previous ? (
        <>
          <div className="video-gallery video-effects">
            {samples.map((sample) => (
              <button
                aria-pressed={sample.transition === transitionOf(scene)}
                key={sample.transition}
                onClick={() => {
                  onChange(scene.id, { transition: sample.transition });
                  onTryEffect(TRANSITION_SECONDS + 0.5);
                }}
                type="button"
              >
                <SceneCanvas
                  captions={captions}
                  imageUrl={imageUrl}
                  mix={sampleMix(sample.transition)}
                  portrait={portrait}
                  previous={{ imageUrl: previousUrl, scene: previous }}
                  scene={sample}
                  size="thumb"
                />
                <span>{TRANSITION_NAME[sample.transition]}</span>
              </button>
            ))}
          </div>
          <button
            className="video-outline video-wide video-minor"
            onClick={() => onCopyToAll("transition")}
            type="button"
          >
            {t("Dùng chuyển cảnh này cho mọi cảnh")}
          </button>
        </>
      ) : (
        <p className="video-note">
          {t(
            "Đây là cảnh đầu nên không có chuyển cảnh. Hãy chọn từ cảnh 2 trở đi."
          )}
        </p>
      )}

      <p className="video-label">{t("Chuyển động của ảnh")}</p>
      {scene.image ? (
        <>
          <fieldset
            aria-label={t("Chuyển động của ảnh")}
            className="video-segment video-motions"
          >
            {MOTIONS.map((item) => (
              <button
                aria-pressed={item === motion}
                key={item}
                onClick={() => {
                  onChange(scene.id, { motion: item });
                  if (item !== "none") {
                    onTryEffect(3);
                  }
                }}
                type="button"
              >
                {MOTION_NAME[item]}
              </button>
            ))}
          </fieldset>
          {motion !== "none" && (
            <p className="video-note">
              {t("Phóng ảnh sẽ cắt bớt một chút ở mép ảnh.")}
            </p>
          )}
          {sceneCount > 1 && (
            <button
              className="video-outline video-wide video-minor"
              onClick={() => onCopyToAll("motion")}
              type="button"
            >
              {t("Dùng chuyển động này cho mọi ảnh")}
            </button>
          )}
        </>
      ) : (
        <p className="video-note">
          {t("Cảnh này chưa có ảnh. Thêm ảnh ở tab Ảnh và bố cục.")}
        </p>
      )}
      <MusicFields {...props} />
    </div>
  );
}

function MusicFields({
  music,
  onAddMusic,
  onMusic,
  uploading,
}: SceneInspectorProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const percent = Math.round((music?.volume ?? 0) * 100);
  return (
    <>
      <p className="video-label video-section">{t("Nhạc nền cho cả video")}</p>
      {music && (
        <p className="video-music" title={music.name}>
          <Music aria-hidden="true" size={16} />
          <span>{music.name}</span>
        </p>
      )}
      <div className="video-image-actions">
        <button
          className="video-outline"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          type="button"
        >
          {uploading ? (
            <Loader2 className="animate-spin" size={16} />
          ) : (
            <Music size={16} />
          )}
          {music ? t("Đổi nhạc") : t("Chọn file nhạc")}
        </button>
        {music && (
          <button
            className="video-outline"
            disabled={uploading}
            onClick={() => onMusic(null)}
            type="button"
          >
            <Trash2 size={16} /> {t("Bỏ nhạc")}
          </button>
        )}
      </div>
      <input
        accept=".mp3,.wav,.m4a,.ogg,.flac"
        aria-label={t("Chọn file nhạc")}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            onAddMusic(file);
          }
        }}
        ref={inputRef}
        type="file"
      />
      {music && (
        <label className="video-field">
          <span className="video-field-row">
            {t("Âm lượng nhạc")}
            <output>{percent}%</output>
          </span>
          <input
            max={100}
            min={0}
            onChange={(event) =>
              onMusic({ ...music, volume: Number(event.target.value) / 100 })
            }
            step={5}
            style={fillStyle(percent, 0, 100)}
            type="range"
            value={percent}
          />
        </label>
      )}
      <p className="video-note">
        {t(
          "Nhạc tự lặp lại cho đủ video, nhỏ đi khi có giọng đọc và nhỏ dần ở cuối. Hãy dùng nhạc bạn có quyền sử dụng."
        )}
      </p>
    </>
  );
}
