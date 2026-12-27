import { type Timeline, VOICE_LEAD, voiceState } from "./timeline";
import type { VideoScene } from "./types";

// Độ to của nhạc nền theo thời gian. Xem trước và xuất MP4 dùng chung.

export const DEFAULT_MUSIC_VOLUME = 0.3;
/** Khi có giọng đọc, nhạc chỉ còn bấy nhiêu phần mức đã chọn. */
const DUCKED = 0.3;
const DUCK_IN = 0.4;
const DUCK_OUT = 0.8;
/** Hai câu đọc gần nhau hơn mức này thì nhạc không to lên ở giữa. */
const JOIN_GAP = 2;
const FADE_IN = 1;
const FADE_OUT = 2.5;
/** Tính lại độ to mỗi 10 ms, ở giữa thì nối thẳng: đủ mịn để không nghe lụp bụp. */
const STEP = 480;

export interface Span {
  end: number;
  start: number;
}

/** Các đoạn có giọng đọc, giây tính từ đầu video. */
export function voiceSpans(scenes: VideoScene[], timeline: Timeline): Span[] {
  const spans: Span[] = [];
  let last: Span | null = null;
  for (const [index, scene] of scenes.entries()) {
    if (voiceState(scene) !== "ready" || !scene.voice) {
      continue;
    }
    const start = timeline.starts[index] + VOICE_LEAD;
    const end = start + scene.voice.duration;
    if (last && start - last.end < JOIN_GAP) {
      last.end = end;
    } else {
      last = { end, start };
      spans.push(last);
    }
  }
  return spans;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** Độ to của nhạc (0 đến 1) tại một thời điểm, chưa nhân mức người dùng chọn. */
export function musicGain(seconds: number, spans: Span[], total: number) {
  let voice = 0;
  for (const { end, start } of spans) {
    const into = (seconds - start) / DUCK_IN + 1;
    const out = (end - seconds) / DUCK_OUT + 1;
    voice = Math.max(voice, clamp(Math.min(into, out)));
  }
  const edges = Math.min(
    clamp(seconds / FADE_IN),
    clamp((total - seconds) / FADE_OUT)
  );
  return edges * (1 - (1 - DUCKED) * voice);
}

/** Trộn giọng (một kênh) với nhạc lặp lại, trả hai kênh trái rồi phải nối nhau.
 *  ``from``: mẫu đầu tiên của ``voice`` trong cả video. */
export function mixMusic(
  voice: Float32Array,
  music: { left: Float32Array; right: Float32Array },
  from: number,
  gainAt: (sample: number) => number
): Float32Array<ArrayBuffer> {
  const { length } = voice;
  const mixed = new Float32Array(length * 2);
  let gain = gainAt(from);
  for (let start = 0; start < length; start += STEP) {
    const next = gainAt(from + start + STEP);
    const end = Math.min(length, start + STEP);
    for (let i = start; i < end; i++) {
      const level = gain + ((next - gain) * (i - start)) / STEP;
      const at = (from + i) % music.left.length;
      mixed[i] = Math.max(-1, Math.min(1, voice[i] + music.left[at] * level));
      mixed[length + i] = Math.max(
        -1,
        Math.min(1, voice[i] + music.right[at] * level)
      );
    }
    gain = next;
  }
  return mixed;
}
