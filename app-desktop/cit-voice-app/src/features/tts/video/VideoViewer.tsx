import {
  Captions,
  Maximize,
  Minimize,
  Pause,
  Play,
  RectangleHorizontal,
  RectangleVertical,
  Scan,
  SkipBack,
  SkipForward,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { t } from "@/i18n";
import { loadPicture } from "./draw-scene";
import { mixAt, motionOf } from "./effects";
import { videoSize } from "./export-video";
import { SceneCanvas } from "./SceneCanvas";
import {
  captionAt,
  FRAME_RATE,
  formatClock,
  sceneFrames,
  sceneIndexAt,
  screenCues,
  type Timeline,
  VOICE_LEAD,
} from "./timeline";
import type { VideoProject } from "./types";
import { usePlayback } from "./use-playback";

interface VideoViewerProps {
  /** Menu Tạo Video đang mở và không có hộp thoại che. */
  active: boolean;
  expanded: boolean;
  fileUrl: (file: string) => string;
  index: number;
  /** Đổi giá trị mỗi khi người dùng tự chọn cảnh: đưa đầu phát về đầu cảnh đó. */
  jump: number;
  onCaptions: (on: boolean) => void;
  onExpand: (on: boolean) => void;
  onIndex: (index: number) => void;
  onPick: (index: number) => void;
  onPortrait: (portrait: boolean) => void;
  project: VideoProject;
  timeline: Timeline;
  /** Đổi mỗi khi người dùng chọn hiệu ứng: chạy thử chừng đó giây của cảnh. */
  tryout: { seconds: number } | null;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  target.closest("input, textarea, select, button, [role=dialog]") !== null;

export const VideoViewer: React.FC<VideoViewerProps> = ({
  active,
  expanded,
  fileUrl,
  index,
  jump,
  onCaptions,
  onExpand,
  onIndex,
  onPick,
  onPortrait,
  project,
  timeline,
  tryout,
}) => {
  const [safeArea, setSafeArea] = useState(false);
  const { captions, portrait, scenes } = project;
  const { pause, play, playing, position, seek, tryOut } = usePlayback({
    fileUrl,
    music: project.music ?? null,
    onSceneChange: onIndex,
    scenes,
    timeline,
  });
  const scene = scenes[index];

  // Chọn cảnh, sửa lời hay đổi thứ tự: dừng phát, về đầu cảnh đang chọn. Không theo
  // dõi index: lúc đang phát nó tự đổi khi sang cảnh mới.
  // biome-ignore lint/correctness/useExhaustiveDependencies: xem trên
  useEffect(() => {
    seek(timeline.starts[index] ?? 0);
  }, [jump, timeline, seek]);

  // Phải nằm sau phần trên: đổi hiệu ứng cũng làm dừng phát và về đầu cảnh.
  const triedRef = useRef(tryout);
  useEffect(() => {
    if (tryout && tryout !== triedRef.current) {
      tryOut(tryout.seconds);
    }
    triedRef.current = tryout;
  }, [tryout, tryOut]);

  useEffect(() => {
    if (!active) {
      pause();
    }
  }, [active, pause]);

  // Nạp sẵn ảnh cảnh kế tiếp, không thì phần chuyển cảnh trôi qua trong lúc chờ ảnh.
  const upcoming = scenes[index + 1]?.image;
  useEffect(() => {
    if (upcoming) {
      loadPicture(fileUrl(upcoming), "full").catch(() => undefined);
    }
  }, [fileUrl, upcoming]);

  const toggle = useCallback(() => {
    if (playing) {
      pause();
    } else {
      play();
    }
  }, [pause, play, playing]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && expanded) {
        onExpand(false);
      } else if (event.code === "Space" && !isTyping(event.target)) {
        event.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, expanded, onExpand, toggle]);

  const cues = useMemo(
    () => (captions ? screenCues(scene, portrait) : []),
    [captions, portrait, scene]
  );
  const local = position - (timeline.starts[index] ?? 0);
  // Đang dừng ở đầu cảnh thì hiện sẵn câu đầu, để thấy phụ đề trông ra sao.
  const caption = captionAt(
    cues,
    playing ? local : Math.max(local, VOICE_LEAD + 0.01)
  );
  const size = videoSize(portrait, 1080);
  // Đang dừng thì hiện trọn cảnh đang chỉnh, không lẫn cảnh trước.
  const before = playing ? scenes[index - 1] : undefined;
  const progress =
    motionOf(scene) === "none" ? 0 : (local * FRAME_RATE) / sceneFrames(scene);

  return (
    <section aria-label={t("Xem trước video")} className="video-viewer">
      <div className="video-tools">
        <fieldset aria-label={t("Tỷ lệ video")} className="video-segment">
          <button
            aria-pressed={!portrait}
            onClick={() => onPortrait(false)}
            type="button"
          >
            <RectangleHorizontal size={16} /> 16:9
          </button>
          <button
            aria-pressed={portrait}
            onClick={() => onPortrait(true)}
            type="button"
          >
            <RectangleVertical size={16} /> 9:16
          </button>
        </fieldset>
        <span className="video-dimensions">
          {size.width} × {size.height}
        </span>
        <span className="video-push" />
        <button
          aria-pressed={safeArea}
          className="video-chip"
          onClick={() => setSafeArea(!safeArea)}
          title={t("Vùng an toàn: chữ nằm trong khung này không bị che mất")}
          type="button"
        >
          <Scan size={16} /> <span>{t("Vùng an toàn")}</span>
        </button>
        <button
          aria-label={expanded ? t("Thu nhỏ (Esc)") : t("Phóng to khung xem")}
          className="video-icon"
          onClick={() => onExpand(!expanded)}
          title={expanded ? t("Thu nhỏ (Esc)") : t("Phóng to khung xem")}
          type="button"
        >
          {expanded ? <Minimize size={17} /> : <Maximize size={17} />}
        </button>
      </div>

      <div className="video-stage">
        <div className="video-frame" data-portrait={portrait || undefined}>
          <SceneCanvas
            caption={caption}
            captions={captions}
            imageUrl={scene.image ? fileUrl(scene.image) : null}
            mix={mixAt(scene, before !== undefined, local)}
            portrait={portrait}
            previous={
              before && {
                imageUrl: before.image ? fileUrl(before.image) : null,
                scene: before,
              }
            }
            progress={progress}
            scene={scene}
            size="full"
          />
          {safeArea && <div className="video-safe" />}
        </div>
      </div>

      <div className="video-transport">
        <button
          aria-label={t("Cảnh trước")}
          className="video-icon"
          disabled={index === 0}
          onClick={() => onPick(index - 1)}
          title={t("Cảnh trước")}
          type="button"
        >
          <SkipBack size={17} />
        </button>
        <button
          aria-label={playing ? t("Tạm dừng") : t("Phát thử")}
          className="studio-primary video-play"
          onClick={toggle}
          title={playing ? t("Tạm dừng") : t("Phát thử")}
          type="button"
        >
          {playing ? (
            <Pause className="fill-current" size={17} />
          ) : (
            <Play className="fill-current" size={17} />
          )}
        </button>
        <button
          aria-label={t("Cảnh sau")}
          className="video-icon"
          disabled={index === scenes.length - 1}
          onClick={() => onPick(index + 1)}
          title={t("Cảnh sau")}
          type="button"
        >
          <SkipForward size={17} />
        </button>
        <span className="video-time">{formatClock(position)}</span>
        <input
          aria-label={t("Tua video")}
          max={timeline.total}
          min={0}
          onChange={(event) => {
            const seconds = Number(event.target.value);
            seek(seconds);
            onIndex(sceneIndexAt(timeline, seconds));
          }}
          step={0.05}
          style={
            {
              "--fill": `${(100 * position) / timeline.total}%`,
            } as React.CSSProperties
          }
          type="range"
          value={position}
        />
        <span>{formatClock(timeline.total)}</span>
        <button
          aria-label={t("Bật hoặc tắt phụ đề")}
          aria-pressed={captions}
          className="video-icon"
          onClick={() => onCaptions(!captions)}
          title={t("Bật hoặc tắt phụ đề")}
          type="button"
        >
          <Captions size={18} />
        </button>
      </div>
    </section>
  );
};
