import { estimateSeconds } from "../speech-estimate";
import type { Cue, VideoScene } from "./types";

// Thời gian của video. Mọi cảnh dài chẵn số khung hình, nên tiếng và hình không lệch
// dần về cuối bài. Xem trước và xuất MP4 dùng chung các hàm này.

export const FRAME_RATE = 30;
/** Im lặng trước và sau lời đọc, để chuyển trang không bị dồn. */
export const VOICE_LEAD = 0.3;
const VOICE_TAIL = 0.6;
const MIN_SCENE_SECONDS = 1;
export const DEFAULT_HOLD = 5;

/** Số ký tự tối đa của một phụ đề trên hình (tối đa 2 dòng). */
const CAPTION_CHARS = { landscape: 84, portrait: 44 };

export type VoiceState = "none" | "missing" | "stale" | "ready";

export function voiceKey(
  scene: Pick<VideoScene, "script" | "speed" | "voiceId">
): string {
  return JSON.stringify([scene.script.trim(), scene.voiceId, scene.speed]);
}

export function voiceState(scene: VideoScene): VoiceState {
  if (!scene.script.trim()) {
    return "none";
  }
  if (!scene.voice) {
    return "missing";
  }
  return scene.voice.key === voiceKey(scene) ? "ready" : "stale";
}

export function needsVoice(scene: VideoScene): boolean {
  const state = voiceState(scene);
  return state === "missing" || state === "stale";
}

/** Số khung hình của cảnh: đo từ giọng thật, chưa có giọng thì ước tính theo lời. */
export function sceneFrames(scene: VideoScene): number {
  const state = voiceState(scene);
  let seconds = scene.hold;
  if (state === "ready" && scene.voice) {
    seconds = VOICE_LEAD + scene.voice.duration + VOICE_TAIL;
  } else if (state !== "none") {
    seconds =
      VOICE_LEAD + estimateSeconds(scene.script, scene.speed) + VOICE_TAIL;
  }
  return Math.ceil(Math.max(MIN_SCENE_SECONDS, seconds) * FRAME_RATE);
}

export interface Timeline {
  /** Giây bắt đầu của từng cảnh. */
  starts: number[];
  total: number;
}

export function buildTimeline(scenes: VideoScene[]): Timeline {
  let frames = 0;
  const starts = scenes.map((scene) => {
    const start = frames / FRAME_RATE;
    frames += sceneFrames(scene);
    return start;
  });
  return { starts, total: frames / FRAME_RATE };
}

export function sceneIndexAt(timeline: Timeline, seconds: number): number {
  let index = 0;
  while (
    index < timeline.starts.length - 1 &&
    seconds >= timeline.starts[index + 1]
  ) {
    index++;
  }
  return index;
}

function splitCue(cue: Cue, maxChars: number): Cue[] {
  if (cue.text.length <= maxChars) {
    return [cue];
  }
  const parts: string[] = [];
  // Chia đều theo số phần cần có, để phần cuối không chỉ còn một từ.
  const target = cue.text.length / Math.ceil(cue.text.length / maxChars);
  let current = "";
  for (const word of cue.text.split(/\s+/)) {
    const next = current ? `${current} ${word}` : word;
    if (current && (next.length > maxChars || current.length >= target)) {
      parts.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  parts.push(current);
  const chars = parts.reduce((sum, part) => sum + part.length, 0);
  let start = cue.start;
  return parts.map((text) => {
    const end = start + ((cue.end - cue.start) * text.length) / chars;
    const piece = { end, start, text };
    start = end;
    return piece;
  });
}

/** Phụ đề của cảnh, giây tính từ đầu cảnh. Chưa có giọng thì chia theo độ dài chữ. */
function sceneCues(scene: VideoScene): Cue[] {
  const state = voiceState(scene);
  if (state === "none") {
    return [];
  }
  if (state === "ready" && scene.voice) {
    return scene.voice.cues.map((cue) => ({
      end: cue.end + VOICE_LEAD,
      start: cue.start + VOICE_LEAD,
      text: cue.text,
    }));
  }
  const text = scene.script
    .replace(/\[[^\]]*\]|<(?:laugh|breath|sigh)>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const sentences = text.split(/(?<=[.!?…])\s+/).filter(Boolean);
  const chars = sentences.reduce((sum, item) => sum + item.length, 0);
  const seconds = sceneFrames(scene) / FRAME_RATE - VOICE_LEAD - VOICE_TAIL;
  let start = VOICE_LEAD;
  return sentences.map((sentence) => {
    const end = start + (seconds * sentence.length) / chars;
    const cue = { end, start, text: sentence };
    start = end;
    return cue;
  });
}

/** Phụ đề hiện trên hình: cắt ngắn theo bề ngang khung. */
export function screenCues(scene: VideoScene, portrait: boolean): Cue[] {
  const max = portrait ? CAPTION_CHARS.portrait : CAPTION_CHARS.landscape;
  return sceneCues(scene).flatMap((cue) => splitCue(cue, max));
}

/** Chữ phụ đề tại một thời điểm trong cảnh; giữa hai câu thì không hiện. */
export function captionAt(cues: Cue[], seconds: number): string {
  return (
    cues.find((cue) => seconds >= cue.start && seconds < cue.end)?.text ?? ""
  );
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${pad(Math.floor(whole / 60))}:${pad(whole % 60)}`;
}

function srtTime(seconds: number): string {
  const ms = Math.round(seconds * 1000);
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

/** Phụ đề của cả video; rỗng khi không cảnh nào có lời. */
export function projectSrt(scenes: VideoScene[]): string {
  const { starts } = buildTimeline(scenes);
  return scenes
    .flatMap((scene, index) =>
      sceneCues(scene).map((cue) => ({
        end: cue.end + starts[index],
        start: cue.start + starts[index],
        text: cue.text,
      }))
    )
    .map(
      (cue, index) =>
        `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.text}\n`
    )
    .join("\n");
}
