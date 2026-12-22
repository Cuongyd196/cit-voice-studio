import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Ước tính thời lượng: người dùng báo app ghi 20 giây mà audio chỉ 14 giây, và đổi
// tốc độ thì con số đứng yên.
const source = await readFile(
  new URL("../src/features/tts/speech-estimate.ts", import.meta.url),
  "utf8"
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const { estimateSeconds, splitDuration, voiceFactor } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

const near = (actual, expected, tolerance) =>
  assert.ok(
    Math.abs(actual / expected - 1) <= tolerance,
    `${actual} không gần ${expected}`
  );

// Giây đo thật với VieNeu v3 Turbo, trung vị của 5 giọng có sẵn, tốc độ 1x.
const MEASURED = [
  [
    "Xin chào các bạn! Chào mừng bạn đến với CIT Voice Studio. Đây là giọng đọc trí tuệ nhân tạo tiếng Việt chất lượng cao, phát âm tự nhiên và truyền cảm.",
    8.8,
  ],
  [
    "Năm 2025, công ty đạt doanh thu 1250 tỷ đồng, tăng 18% so với năm 2024. Hotline: 0987654321.",
    11.2,
  ],
  [
    "Mình vừa thử một công cụ mới. Nó chạy ngay trên máy, không cần mạng. [nghỉ 2s] Tốc độ khá ổn! Giọng nghe tự nhiên. Anh em có thể tải về dùng thử, hoàn toàn miễn phí.",
    11.2,
  ],
];

test("sát thời lượng đo thật", () => {
  for (const [text, seconds] of MEASURED) {
    near(estimateSeconds(text), seconds, 0.12);
  }
});

test("đổi tốc độ thì đổi theo, riêng thẻ nghỉ giữ nguyên", () => {
  const text = MEASURED[0][0];
  near(estimateSeconds(text, 2), estimateSeconds(text) / 2, 0.001);
  const pause = (speed) =>
    estimateSeconds(`${text} [nghỉ 2s]`, speed) - estimateSeconds(text, speed);
  near(pause(1), 2, 0.001);
  near(pause(1.5), 2, 0.001);
  near(estimateSeconds("[nghỉ 500ms]"), 0.5, 0.001);
});

test("văn bản trống hoặc chỉ có dấu thì bằng 0", () => {
  assert.equal(estimateSeconds(""), 0);
  assert.equal(estimateSeconds("  ... !\n"), 0);
});

test("học theo giọng đang chọn, bỏ bài không dùng được", () => {
  const text = MEASURED[0][0];
  const base = estimateSeconds(text);
  const item = {
    durationSeconds: base * 1.3,
    mode: "tts",
    model: "turbo",
    speed: 1,
    text,
    voiceId: "a",
  };
  near(voiceFactor([item], "a", "turbo"), 1.3, 0.001);
  // Bài đọc 1.5x vẫn cho ra đúng nhịp của giọng.
  const fast = { ...item, durationSeconds: (base * 1.3) / 1.5, speed: 1.5 };
  near(voiceFactor([fast], "a", "turbo"), 1.3, 0.001);
  assert.equal(voiceFactor([item], "b", "turbo"), 1);
  assert.equal(voiceFactor([item], "a", "nano"), 1);
  assert.equal(voiceFactor([{ ...item, speed: undefined }], "a", "turbo"), 1);
  assert.equal(voiceFactor([{ ...item, mode: "pdf" }], "a", "turbo"), 1);
});

test("đổi ra phút và giây", () => {
  assert.deepEqual(splitDuration(0), { minutes: 0, seconds: 0 });
  assert.deepEqual(splitDuration(0.2), { minutes: 0, seconds: 1 });
  assert.deepEqual(splitDuration(59.6), { minutes: 1, seconds: 0 });
  assert.deepEqual(splitDuration(125), { minutes: 2, seconds: 5 });
});

test("bài rất dài vẫn tính nhanh", () => {
  const long = `${MEASURED[0][0]} `.repeat(1500);
  const start = performance.now();
  estimateSeconds(long);
  assert.ok(performance.now() - start < 1000);
});
