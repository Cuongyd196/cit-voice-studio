// Ước tính thời lượng bài đọc trước khi tạo. Con số dựa trên lượng chữ thật sự
// được đọc (âm tiết, số, chữ viết tắt), dấu câu, thẻ nghỉ và tốc độ đang chọn;
// sau đó chỉnh theo các bài đã tạo bằng chính giọng đó, vì mỗi giọng đọc nhanh
// chậm khác nhau (đo thật: 2,8 tới 4,5 từ/giây).

/** Giây cho một âm tiết và cho chỗ ngắt, đo trên các giọng có sẵn ở tốc độ 1x. */
const SECONDS_PER_SYLLABLE = 0.22;
const SENTENCE_PAUSE = 0.4;
const COMMA_PAUSE = 0.2;
/** Tiếng cười, thở dài, hắng giọng. */
const EMOTION_SECONDS = 0.8;
/** "2026" = "hai nghìn không trăm hai mươi sáu": khoảng 1,5 âm tiết mỗi chữ số. */
const SYLLABLES_PER_DIGIT = 1.4;
/** Giới hạn của thẻ nghỉ, giống máy chủ. */
const MAX_PAUSE_SECONDS = 10;

/** Chỉnh theo giọng: lấy các bài gần nhất, bỏ bài quá ngắn vì sai số lớn. */
const VOICE_SAMPLES = 5;
const MIN_SAMPLE_SECONDS = 3;
const MIN_FACTOR = 0.5;
const MAX_FACTOR = 2;

const PAUSE_TAG =
  /\[\s*(?:nghỉ|pause)\s+(\d+(?:[.,]\d+)?)\s*(ms|s|giây)?\s*\]/giu;
const EMOTION_TAG = /\[[^\]\n]{1,30}\]|<[a-z_]{1,20}>/giu;
const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
const DIGIT = /\d/gu;
const WORD = /\p{L}[\p{L}\p{M}]*/gu;
const COMBINING = /\p{M}/gu;
const LATIN = /^[a-z]+$/;
const VOWELS = /[aeiouy]+/g;
const ACRONYM = /^\p{Lu}{2,6}$/u;
const SENTENCE_END = /[.!?…。！？]+(?=\s|$)|[。！？]|\n+/gu;
const COMMA = /[,;:，、；：](?!\d)/gu;

/** Bài đã tạo, đủ để biết giọng đó đọc nhanh hay chậm. */
export interface SpokenSample {
  durationSeconds: number;
  mode?: string;
  model?: string;
  speed?: number;
  text: string;
  voiceId?: string;
}

function count(text: string, pattern: RegExp): number {
  return text.match(pattern)?.length ?? 0;
}

function wordSyllables(word: string, shouting: boolean): number {
  if (!shouting && ACRONYM.test(word)) {
    return word.length; // "CIT", "AI": đọc từng chữ cái
  }
  const plain = word
    .normalize("NFD")
    .replace(COMBINING, "")
    .toLowerCase()
    .replace(/đ/g, "d");
  if (!LATIN.test(plain)) {
    return Math.max(1, plain.length / 2.5); // chữ Nga, Hindi, Ả Rập...
  }
  const groups = count(plain, VOWELS);
  // "e" câm cuối từ tiếng Anh ("voice"); tiếng Việt chỉ có một cụm nguyên âm.
  const silent = groups > 1 && plain.endsWith("e") ? 1 : 0;
  return Math.max(1, groups - silent);
}

function syllables(text: string): number {
  const rest = text.replace(CJK, " ");
  // Cả bài viết HOA thì đó là chữ thường viết to, không phải chữ viết tắt.
  const shouting = rest === rest.toUpperCase();
  let total = count(text, CJK) + count(rest, DIGIT) * SYLLABLES_PER_DIGIT;
  for (const word of rest.match(WORD) ?? []) {
    total += wordSyllables(word, shouting);
  }
  return total;
}

/** Phần giọng đọc (đổi theo tốc độ) và phần nghỉ cố định, ở tốc độ 1x. */
function measure(text: string): { silence: number; speech: number } {
  let silence = 0;
  const spoken = text.replace(PAUSE_TAG, (_, value: string, unit?: string) => {
    const amount = Number(value.replace(",", "."));
    silence += Math.min(
      MAX_PAUSE_SECONDS,
      unit?.toLowerCase() === "ms" ? amount / 1000 : amount
    );
    return " ";
  });
  const plain = spoken.replace(EMOTION_TAG, " ").trim();
  const read = syllables(plain);
  if (read === 0) {
    return { silence, speech: 0 };
  }
  const breaks = plain.replace(/[\s.!?…。！？]+$/u, "");
  return {
    silence,
    speech:
      read * SECONDS_PER_SYLLABLE +
      count(breaks, SENTENCE_END) * SENTENCE_PAUSE +
      count(breaks, COMMA) * COMMA_PAUSE +
      count(spoken, EMOTION_TAG) * EMOTION_SECONDS,
  };
}

/** Số giây ước tính của bài đọc; ``factor`` lấy từ ``voiceFactor``. */
export function estimateSeconds(text: string, speed = 1, factor = 1): number {
  const { silence, speech } = measure(text);
  return (speech * factor) / (speed > 0 ? speed : 1) + silence;
}

/**
 * Giọng đang chọn đọc chậm (>1) hay nhanh (<1) hơn mức chung, theo các bài gần
 * nhất tạo bằng giọng và mô hình đó. ``history`` xếp mới nhất trước.
 */
export function voiceFactor(
  history: SpokenSample[],
  voiceId: string,
  model: string
): number {
  const factors: number[] = [];
  for (const item of history) {
    // Bài cũ không ghi tốc độ thì không biết giọng đọc nhanh hay do tốc độ.
    if (
      item.voiceId !== voiceId ||
      item.model !== model ||
      item.mode !== "tts" ||
      !item.speed ||
      item.durationSeconds < MIN_SAMPLE_SECONDS
    ) {
      continue;
    }
    const { silence, speech } = measure(item.text);
    const actual = (item.durationSeconds - silence) * item.speed;
    if (speech > 0 && actual > 0) {
      factors.push(actual / speech);
    }
    if (factors.length === VOICE_SAMPLES) {
      break;
    }
  }
  if (factors.length === 0) {
    return 1;
  }
  factors.sort((a, b) => a - b);
  const median = factors[Math.floor(factors.length / 2)];
  return Math.min(MAX_FACTOR, Math.max(MIN_FACTOR, median));
}

/** "14" giây, hoặc phút và giây cho bài dài. */
export function splitDuration(seconds: number): {
  minutes: number;
  seconds: number;
} {
  const total = seconds > 0 ? Math.max(1, Math.round(seconds)) : 0;
  return { minutes: Math.floor(total / 60), seconds: total % 60 };
}
