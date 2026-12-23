// Giọng mẫu để nhân bản. Engine dùng tối đa 8 giây, nên app chọn sẵn đoạn tốt nhất
// dài tối đa 8 giây. Người dùng chọn được tới 15 giây (giới hạn của máy chủ); khi đó
// máy chủ tự lấy phần dùng được trong đoạn, cắt ở chỗ ngắt hơi (apps/ref_prep.py).
export const REF_MAX_SECONDS = 15;
export const REF_MIN_SECONDS = 3;
export const REF_USED_SECONDS = 8;

// Phần đầu file được giải mã để người dùng chọn đoạn. File ghi âm dài hàng giờ
// không giải mã trọn (trang treo, xem audio-engine.decodeReferenceAudio), và
// mẫu tốt thường nằm ở vài phút đầu.
export const REF_EDIT_MAX_SECONDS = 120;

const LEAD_SECONDS = 0.1; // giữ chút im lặng trước tiếng đầu tiên

export interface RefSelection {
  length: number; // giây
  start: number; // giây
}

/**
 * Đưa đoạn chọn về hợp lệ với file dài ``duration`` giây: độ dài trong
 * [REF_MIN_SECONDS, REF_MAX_SECONDS] (file ngắn hơn mức tối thiểu thì lấy cả
 * file) và không tràn ra ngoài file.
 */
export function clampSelection(
  sel: RefSelection,
  duration: number
): RefSelection {
  const maxLen = Math.min(REF_MAX_SECONDS, duration);
  const minLen = Math.min(REF_MIN_SECONDS, maxLen);
  const length = Math.min(maxLen, Math.max(minLen, sel.length));
  const start = Math.min(Math.max(0, sel.start), duration - length);
  return { start: Math.max(0, start), length };
}

const FRAME_SECONDS = 0.02; // khung 20 ms để đo độ to
const MIN_VOICED_FRAMES = 3; // tiếng phải kéo dài >= 60 ms, bỏ qua tiếng click
const MIN_PHRASE_FRAMES = 15; // cụm rời ngắn hơn 300 ms là tiếng gõ, tiếng bấm
const PHRASE_GAP_FRAMES = 9; // lặng >= 180 ms là chỗ ngắt hơi
const KEPT_PAUSE_SECONDS = 0.25; // máy chủ rút khoảng lặng dài còn chừng này (ref_prep.py)
const TAIL_SECONDS = 0.2; // giữ chút đuôi sau tiếng cuối cùng
const CLIP_LEVEL = 0.99;

const toDb = (v: number) => 20 * Math.log10(Math.max(v, 1e-9));

/** Phân vị ``q`` (0–1) của mảng số, không đổi mảng gốc. */
function quantile(values: number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

/** ``[đầu, cuối)`` tính theo khung 20 ms. */
type FrameSpan = [number, number];

interface SpeechMap {
  clipped: number[]; // tỉ lệ mẫu vỡ tiếng của từng khung
  levels: number[]; // độ to (dB) của từng khung
  peak: number; // mức tiếng nói to của cả bản thu
  phrases: FrameSpan[]; // các cụm nói, cách nhau bằng chỗ ngắt hơi
  threshold: number;
}

/**
 * Tìm các cụm nói. Độ to được so với ồn nền của chính bản thu, thay vì một ngưỡng
 * cố định: micro webcam/laptop có ồn nền và tiếng click lúc bắt đầu thu vượt
 * -40 dBFS, nên ngưỡng cố định coi đó là tiếng nói.
 */
function mapSpeech(samples: Float32Array, frame: number): SpeechMap {
  const levels: number[] = [];
  const clipped: number[] = [];
  for (let from = 0; from + frame <= samples.length; from += frame) {
    let sum = 0;
    let over = 0;
    for (let i = from; i < from + frame; i++) {
      sum += samples[i] * samples[i];
      if (Math.abs(samples[i]) >= CLIP_LEVEL) {
        over++;
      }
    }
    levels.push(toDb(Math.sqrt(sum / frame)));
    clipped.push(over / frame);
  }
  if (levels.length === 0) {
    return { clipped, levels, peak: 0, phrases: [], threshold: 0 };
  }
  const noise = quantile(levels, 0.1);
  const peak = quantile(levels, 0.95);
  // Trên ồn nền 10 dB, không thấp hơn đỉnh quá 25 dB; nhưng luôn dưới đỉnh
  // 6 dB để bản thu toàn tiếng nói (ồn nền = đỉnh) vẫn nhận ra.
  const threshold = Math.min(Math.max(noise + 10, peak - 25, -60), peak - 6);

  const phrases: FrameSpan[] = [];
  const addRun = (from: number, to: number) => {
    if (to - from < MIN_VOICED_FRAMES) {
      return;
    }
    const last = phrases[phrases.length - 1];
    if (last && from - last[1] < PHRASE_GAP_FRAMES) {
      last[1] = to;
    } else {
      phrases.push([from, to]);
    }
  };
  let runStart = -1;
  for (let f = 0; f <= levels.length; f++) {
    const loud = f < levels.length && levels[f] > threshold;
    if (loud && runStart < 0) {
      runStart = f;
    } else if (!loud && runStart >= 0) {
      addRun(runStart, f);
      runStart = -1;
    }
  }
  const spoken = phrases.filter(([from, to]) => to - from >= MIN_PHRASE_FRAMES);
  return { clipped, levels, peak, phrases: spoken, threshold };
}

/** Khung nhỏ tiếng nhất trong ``[from, to)``; bằng nhau thì lấy khung sau cùng. */
function quietestFrame(levels: number[], from: number, to: number): number {
  let best = to - 1;
  for (let f = to - 2; f >= from; f--) {
    if (levels[f] < levels[best]) {
      best = f;
    }
  }
  return best;
}

/**
 * Các đoạn đáng xét: những cụm nói liền kề trọn vẹn, dài tối đa ``limit`` khung sau
 * khi máy chủ rút khoảng lặng (chưa rút thì tối đa ``rawLimit``). Cụm dài hơn thế (đọc không ngắt hơi) thì cắt ở chỗ nhỏ tiếng nhất, giữa hai tiếng.
 */
function candidateSpans(
  { levels, phrases }: SpeechMap,
  limit: number,
  rawLimit: number
) {
  const spans: FrameSpan[] = [];
  const keptPause = Math.round(KEPT_PAUSE_SECONDS / FRAME_SECONDS);
  const second = Math.round(1 / FRAME_SECONDS);
  for (let i = 0; i < phrases.length; i++) {
    const [from, to] = phrases[i];
    if (to - from > limit) {
      for (let s = from; s === from || s + limit <= to; s += second) {
        const start =
          s === from ? s : quietestFrame(levels, s - second / 2, s + 1);
        const end = Math.min(to, start + limit);
        const cut = quietestFrame(levels, end - Math.round(1.5 * second), end);
        spans.push([start, cut + 1]);
      }
      continue;
    }
    let kept = 0;
    for (let j = i; j < phrases.length; j++) {
      const [next, end] = phrases[j];
      const pause = j > i ? next - phrases[j - 1][1] : 0;
      kept += end - next + Math.min(pause, keptPause);
      if (kept > limit || end - from > rawLimit) {
        break;
      }
      spans.push([from, end]);
    }
  }
  return spans;
}

/**
 * Điểm của một đoạn làm mẫu giọng: nhiều tiếng nói, tiếng nói nổi rõ trên nền (nền
 * ồn hay nhạc làm các khe giữa tiếng bị lấp), không vỡ tiếng, không quá nhỏ.
 */
function scoreSpan(map: SpeechMap, [from, to]: FrameSpan, limit: number) {
  const levels = map.levels.slice(from, to);
  const voiced = levels.filter((db) => db > map.threshold);
  if (voiced.length === 0) {
    return 0;
  }
  const speech = Math.min(1, voiced.length / (0.8 * limit));
  const level = quantile(voiced, 0.5);
  const clarity = Math.min(30, level - quantile(levels, 0.1)) / 30;
  const clip = map.clipped.slice(from, to).reduce((sum, v) => sum + v, 0);
  const clipping = Math.min(1, (clip / levels.length) * 200);
  const quiet = Math.min(1, Math.max(0, map.peak - level - 10) / 10);
  return 5 * speech + 3 * clarity - 3 * clipping - 2 * quiet;
}

/**
 * Đoạn mẫu tốt nhất trong cả bản thu, bắt đầu và kết thúc ở chỗ ngắt hơi, có tối đa
 * ``REF_USED_SECONDS`` giây tiếng nói (dài hơn nếu giữa chừng có khoảng lặng lâu). Các đoạn ngang điểm thì lấy đoạn sớm nhất. Đây chỉ là
 * gợi ý theo độ to: app không phân biệt được người nói này với người nói khác.
 */
export function bestSelection(
  samples: Float32Array,
  sampleRate: number
): RefSelection {
  const duration = samples.length / sampleRate;
  const frame = Math.max(1, Math.round(FRAME_SECONDS * sampleRate));
  const frameSeconds = frame / sampleRate;
  const map = mapSpeech(samples, frame);
  const limit = Math.round(
    (REF_USED_SECONDS - LEAD_SECONDS - TAIL_SECONDS) / frameSeconds
  );
  const rawLimit = Math.floor(
    (REF_MAX_SECONDS - LEAD_SECONDS - TAIL_SECONDS) / frameSeconds
  );
  let best: FrameSpan | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const span of candidateSpans(map, limit, rawLimit)) {
    const score = scoreSpan(map, span, limit);
    if (score > bestScore + 0.05) {
      best = span;
      bestScore = score;
    }
  }
  if (!best) {
    return clampSelection({ start: 0, length: REF_USED_SECONDS }, duration);
  }
  const start = Math.max(0, best[0] * frameSeconds - LEAD_SECONDS);
  const end = Math.min(duration, best[1] * frameSeconds + TAIL_SECONDS);
  return clampSelection({ start, length: end - start }, duration);
}

/** Các cụm nói ``[đầu, cuối]`` (giây) trong bản thu. */
export function speechSpans(
  samples: Float32Array,
  sampleRate: number
): [number, number][] {
  const frame = Math.max(1, Math.round(FRAME_SECONDS * sampleRate));
  const seconds = frame / sampleRate;
  return mapSpeech(samples, frame).phrases.map(([from, to]) => [
    from * seconds,
    to * seconds,
  ]);
}

/** Số giây có tiếng nói nằm trong đoạn chọn. */
export function speechSecondsIn(
  spans: [number, number][],
  { start, length }: RefSelection
): number {
  return spans.reduce(
    (sum, [from, to]) =>
      sum + Math.max(0, Math.min(to, start + length) - Math.max(from, start)),
    0
  );
}

/**
 * Dời một mép của đoạn chọn tới ``seconds``, giữ nguyên mép kia; độ dài vẫn
 * trong [REF_MIN_SECONDS, REF_MAX_SECONDS] và nằm trong file.
 */
export function moveSelectionEdge(
  sel: RefSelection,
  edge: "start" | "end",
  seconds: number,
  duration: number
): RefSelection {
  const maxLen = Math.min(REF_MAX_SECONDS, duration);
  const minLen = Math.min(REF_MIN_SECONDS, maxLen);
  const end = sel.start + sel.length;
  if (edge === "start") {
    const lo = Math.max(0, end - maxLen);
    const hi = Math.max(lo, end - minLen);
    const start = Math.min(hi, Math.max(lo, seconds));
    return clampSelection({ start, length: end - start }, duration);
  }
  const lo = Math.min(duration, sel.start + minLen);
  const hi = Math.min(duration, sel.start + maxLen);
  const newEnd = Math.min(hi, Math.max(lo, seconds));
  return clampSelection(
    { start: sel.start, length: newEnd - sel.start },
    duration
  );
}

/**
 * Biên độ đỉnh của ``buckets`` khoảng đều nhau, để vẽ dạng sóng. Tính một lần
 * cho cả file; vẽ lại khi đổi đoạn chọn không phải quét lại hàng triệu mẫu.
 */
export function computePeaks(
  samples: Float32Array,
  buckets: number
): Float32Array {
  const peaks = new Float32Array(Math.max(0, buckets));
  if (buckets <= 0 || samples.length === 0) {
    return peaks;
  }
  const step = samples.length / buckets;
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor(b * step);
    const to = Math.min(
      samples.length,
      Math.max(from + 1, Math.floor((b + 1) * step))
    );
    let peak = 0;
    for (let i = from; i < to; i++) {
      const v = Math.abs(samples[i]);
      if (v > peak) {
        peak = v;
      }
    }
    peaks[b] = peak;
  }
  return peaks;
}

/** WAV 16-bit PCM mono của ``samples[start, end)``. */
export function encodeWav(
  samples: Float32Array,
  sampleRate: number,
  start = 0,
  end: number = samples.length
): Blob {
  const from = Math.max(0, Math.min(samples.length, Math.round(start)));
  const to = Math.max(from, Math.min(samples.length, Math.round(end)));
  const n = to - from;
  const buffer = new ArrayBuffer(44 + n * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + n * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, "data");
  view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const s = Math.max(-1, Math.min(1, samples[from + i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x80_00 : s * 0x7f_ff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}
