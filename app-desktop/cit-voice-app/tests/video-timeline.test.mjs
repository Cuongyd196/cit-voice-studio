import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Thời gian của Tạo Video: xem trước, phụ đề và file MP4 đều tính từ đây. Lệch một
// chỗ là tiếng và hình trôi khỏi nhau về cuối bài.
const compile = async (path) => {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return outputText;
};
const toUrl = (code) =>
  `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`;
const estimate = toUrl(await compile("../src/features/tts/speech-estimate.ts"));
const timelineCode = await compile("../src/features/tts/video/timeline.ts");
const {
  buildTimeline,
  captionAt,
  needsVoice,
  projectSrt,
  sceneFrames,
  sceneIndexAt,
  screenCues,
  VOICE_LEAD,
  voiceKey,
  voiceState,
} = await import(toUrl(timelineCode.replace("../speech-estimate", estimate)));

const scene = (change = {}) => ({
  background: "#ffffff",
  desc: "",
  hold: 5,
  id: "a",
  layout: "center",
  script: "",
  speed: 1,
  tag: "",
  title: "",
  voiceId: "Minh Đức",
  ...change,
});
const voiced = (script, duration, cues) => {
  const base = scene({ script });
  return {
    ...base,
    voice: { cues, duration, file: "x.wav", key: voiceKey(base) },
  };
};

test("sửa lời, giọng hoặc tốc độ thì phải tạo lại; sửa về như cũ thì dùng tiếp", () => {
  const ready = voiced("Xin chào các em.", 2, []);
  assert.equal(voiceState(ready), "ready");
  for (const change of [
    { script: "Khác." },
    { voiceId: "B" },
    { speed: 1.2 },
  ]) {
    assert.equal(voiceState({ ...ready, ...change }), "stale");
  }
  assert.equal(needsVoice({ ...ready, title: "Tiêu đề khác" }), false);
  assert.equal(voiceState({ ...ready, script: " Xin chào các em. " }), "ready");
  assert.equal(voiceState(scene({ script: "Mới" })), "missing");
  assert.equal(voiceState({ ...ready, script: "  " }), "none");
});

test("cảnh dài chẵn khung hình và đủ chứa hết giọng", () => {
  for (const duration of [0.4, 1.2345, 7.9999, 61.01]) {
    const frames = sceneFrames(voiced("Lời.", duration, []));
    assert.equal(frames, Math.trunc(frames));
    assert.ok(frames / 30 >= VOICE_LEAD + duration);
  }
  assert.equal(sceneFrames(scene({ hold: 8 })), 240);
});

test("mốc các cảnh nối liền nhau", () => {
  const scenes = [scene(), voiced("Lời.", 2.02, []), scene({ hold: 3 })];
  const timeline = buildTimeline(scenes);
  assert.equal(timeline.starts[0], 0);
  assert.equal(timeline.starts[1], 5);
  assert.equal(timeline.total - timeline.starts[2], 3);
  assert.equal(sceneIndexAt(timeline, 4.99), 0);
  assert.equal(sceneIndexAt(timeline, 5), 1);
  assert.equal(sceneIndexAt(timeline, 999), 2);
});

test("phụ đề khung dọc cắt ngắn, giữ đủ chữ và đúng thời gian", () => {
  const text =
    "Ánh nắng làm ấm mặt hồ và nước dần chuyển thành hơi nước bay lên cao";
  const item = voiced(text, 6, [{ end: 6, start: 0, text }]);
  assert.equal(screenCues(item, false).length, 1);
  const cues = screenCues(item, true);
  assert.ok(cues.length > 1);
  assert.ok(cues.every((cue) => cue.text.length <= 44));
  assert.equal(cues.map((cue) => cue.text).join(" "), text);
  assert.ok(Math.abs(cues.at(-1).end - (6 + VOICE_LEAD)) < 1e-9);
  assert.equal(captionAt(cues, 0), "");
  assert.equal(captionAt(cues, VOICE_LEAD), cues[0].text);
});

test("file SRT tính mốc theo cả video và bỏ thẻ cảm xúc khi chưa có giọng", () => {
  const srt = projectSrt([
    scene(),
    voiced("Xin chào.", 1.5, [{ end: 1.5, start: 0, text: "Xin chào." }]),
  ]);
  assert.equal(srt, "1\n00:00:05,300 --> 00:00:06,800\nXin chào.\n");
  assert.equal(projectSrt([scene()]), "");
  assert.ok(!projectSrt([scene({ script: "Vui quá [cười]." })]).includes("["));
});
