import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Chuyển cảnh, chuyển động ảnh và nhạc nền: khung xem trước và file MP4 cùng tính từ
// đây, sai là hình giật hoặc nhạc lấn giọng đọc.
const compile = async (path, links = {}) => {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  let { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  for (const [name, url] of Object.entries(links)) {
    outputText = outputText.replace(`"${name}"`, `"${url}"`);
  }
  return `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`;
};
const root = "../src/features/tts";
const estimate = await compile(`${root}/speech-estimate.ts`);
const timelineUrl = await compile(`${root}/video/timeline.ts`, {
  "../speech-estimate": estimate,
});
const {
  mixAt,
  motionOf,
  TRANSITION_SECONDS,
  TRANSITIONS,
  transitionOf,
  zoomAt,
} = await import(await compile(`${root}/video/effects.ts`));
const { mixMusic, musicGain, voiceSpans } = await import(
  await compile(`${root}/video/music.ts`, { "./timeline": timelineUrl })
);
const { buildTimeline, VOICE_LEAD, voiceKey } = await import(timelineUrl);

const near = (a, b, gap = 1e-6) =>
  assert.ok(Math.abs(a - b) <= gap, `${a} ≠ ${b}`);
const scene = (change = {}) => ({
  hold: 5,
  script: "",
  speed: 1,
  voiceId: "",
  ...change,
});
const voiced = (duration) => {
  const base = scene({ script: "Lời." });
  return {
    ...base,
    voice: { cues: [], duration, file: "x.wav", key: voiceKey(base) },
  };
};

test("chuyển cảnh đi từ cảnh trước sang hẳn cảnh này, không lùi lại", () => {
  for (const transition of TRANSITIONS.filter((id) => id !== "none")) {
    const item = scene({ transition });
    assert.equal(mixAt(item, true, 0), 0);
    assert.equal(mixAt(item, true, TRANSITION_SECONDS), 1);
    let last = 0;
    for (let frame = 0; frame <= 30; frame++) {
      const mix = mixAt(item, true, frame / 30);
      assert.ok(mix >= last && mix <= 1);
      last = mix;
    }
    assert.equal(mixAt(item, false, 0), 1); // cảnh đầu không có gì để chuyển
  }
});

test("dự án cũ không tự có hiệu ứng, giá trị lạ thì bỏ qua", () => {
  const old = scene({ image: "x.png" });
  assert.equal(transitionOf(old), "none");
  assert.equal(motionOf(old), "none");
  assert.equal(mixAt(old, true, 0), 1);
  assert.equal(zoomAt(old, 0.5), 1);
  assert.equal(transitionOf(scene({ transition: "lạ" })), "none");
  assert.equal(motionOf(scene({ motion: "in" })), "none"); // không có ảnh
});

test("ảnh phóng dần, không bao giờ nhỏ hơn khung", () => {
  const zoomIn = scene({ image: "x.png", motion: "in" });
  const zoomOut = scene({ image: "x.png", motion: "out" });
  assert.equal(zoomAt(zoomIn, 0), 1);
  assert.ok(zoomAt(zoomIn, 1) > 1);
  near(zoomAt(zoomOut, 0), zoomAt(zoomIn, 1));
  for (const progress of [-1, 0, 0.3, 1, 2]) {
    assert.ok(zoomAt(zoomIn, progress) >= 1);
    assert.ok(zoomAt(zoomOut, progress) >= 1);
  }
});

test("các câu đọc liền nhau tính là một đoạn, cảnh không lời thì tách ra", () => {
  const scenes = [voiced(3), voiced(2), scene({ hold: 6 }), voiced(1)];
  const timeline = buildTimeline(scenes);
  const spans = voiceSpans(scenes, timeline);
  assert.equal(spans.length, 2);
  near(spans[0].start, VOICE_LEAD);
  near(spans[0].end, timeline.starts[1] + VOICE_LEAD + 2);
  near(spans[1].start, timeline.starts[3] + VOICE_LEAD);
});

test("nhạc nhỏ đi khi có giọng, vào ra êm ở hai đầu video", () => {
  const spans = [{ end: 20, start: 10 }];
  assert.equal(musicGain(0, spans, 40), 0);
  assert.equal(musicGain(5, spans, 40), 1);
  near(musicGain(10, spans, 40), 0.3); // đã nhỏ hẳn khi câu đọc bắt đầu
  near(musicGain(15, spans, 40), 0.3);
  assert.equal(musicGain(25, spans, 40), 1);
  assert.equal(musicGain(40, spans, 40), 0);
  let last = 0;
  for (let ms = 0; ms <= 40_000; ms += 10) {
    const gain = musicGain(ms / 1000, spans, 40);
    assert.ok(Math.abs(gain - last) < 0.03, `nhảy ở ${ms} ms`);
    last = gain;
  }
});

test("trộn nhạc: lặp đúng chỗ, giữ nguyên giọng, chia đoạn không để lại vết", () => {
  const music = {
    left: Float32Array.from({ length: 700 }, (_, i) => i / 1000),
    right: Float32Array.from({ length: 700 }, (_, i) => -i / 1000),
  };
  const voice = Float32Array.from({ length: 3000 }, (_, i) => Math.sin(i / 20));
  const silent = mixMusic(voice, music, 0, () => 0);
  assert.deepEqual(silent.slice(0, 3000), voice);
  assert.deepEqual(silent.slice(3000), voice);

  const gainAt = (sample) => 0.2 + sample / 100_000;
  const whole = mixMusic(new Float32Array(2880), music, 0, gainAt);
  near(whole[1500], music.left[1500 % 700] * gainAt(1500), 1e-4);
  near(whole[2880 + 1500], -whole[1500]);
  const second = mixMusic(new Float32Array(1440), music, 1440, gainAt);
  for (let i = 0; i < 1440; i++) {
    near(second[i], whole[1440 + i]);
  }

  const loud = mixMusic(voice.fill(0.9), music, 0, () => 1);
  assert.ok(loud.every((value) => value >= -1 && value <= 1));
});
