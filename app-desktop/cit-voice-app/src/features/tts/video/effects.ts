import type { VideoScene } from "./types";

// Chuyển cảnh và chuyển động ảnh theo thời gian. Chỉ tính toán: draw-scene.ts vẽ,
// khung xem trước và export-video.ts cùng dùng nên xem sao thì xuất ra vậy.

export const TRANSITIONS = [
  "none",
  "fade",
  "black",
  "push",
  "wipe",
  "zoom",
] as const;
export const MOTIONS = ["none", "in", "out"] as const;

export type TransitionId = (typeof TRANSITIONS)[number];
export type MotionId = (typeof MOTIONS)[number];

export const DEFAULT_TRANSITION: TransitionId = "fade";
/** Nằm trong những giây đầu của cảnh mới, không làm video dài thêm. Cảnh ngắn nhất
 *  là 1 giây nên luôn chuyển xong trước khi hết cảnh. */
export const TRANSITION_SECONDS = 0.6;
/** Ảnh phóng thêm bấy nhiêu phần khi chạy hết cảnh. */
const MOTION_ZOOM = 0.1;

const known = <T extends string>(
  list: readonly T[],
  value: string | undefined,
  fallback: T
): T => list.find((item) => item === value) ?? fallback;

/** Dự án cũ chưa có hai trường này: giữ nguyên như trước, không hiệu ứng. */
export const transitionOf = (scene: Pick<VideoScene, "transition">) =>
  known(TRANSITIONS, scene.transition, "none");
export const motionOf = (scene: Pick<VideoScene, "image" | "motion">) =>
  scene.image ? known(MOTIONS, scene.motion, "none") : "none";

/** Độ phóng của ảnh khi cảnh đã chạy được ``progress`` (0 đến 1). */
export function zoomAt(
  scene: Pick<VideoScene, "image" | "motion">,
  progress: number
): number {
  const motion = motionOf(scene);
  if (motion === "none") {
    return 1;
  }
  const done = Math.max(0, Math.min(1, progress));
  return 1 + MOTION_ZOOM * (motion === "in" ? done : 1 - done);
}

/** Đã chuyển được bao nhiêu từ cảnh trước sang cảnh này; 1 là xong. */
export function mixAt(
  scene: Pick<VideoScene, "transition">,
  hasPrevious: boolean,
  seconds: number
): number {
  if (!hasPrevious || transitionOf(scene) === "none") {
    return 1;
  }
  const part = Math.max(0, Math.min(1, seconds / TRANSITION_SECONDS));
  return part * part * (3 - 2 * part); // vào và ra êm, không giật
}
