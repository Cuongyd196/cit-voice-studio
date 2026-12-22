import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Logic chọn đoạn giọng mẫu (issue #2), chạy thật không cần trình duyệt.
const source = await readFile(
  new URL("../src/features/tts/ref-audio.ts", import.meta.url),
  "utf8"
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const ref = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

const SR = 1000; // tần số nhỏ cho test nhanh; logic tính theo giây

/** ``seconds`` giây, im lặng tới ``voiceFrom`` rồi có tiếng. */
function clip(seconds, voiceFrom = 0) {
  const s = new Float32Array(seconds * SR);
  for (let i = Math.round(voiceFrom * SR); i < s.length; i++) {
    s[i] = 0.5;
  }
  return s;
}

test("đoạn mặc định dài đúng phần mô hình dùng, bắt đầu ngay trước tiếng đầu tiên", () => {
  const sel = ref.bestSelection(clip(60, 20), SR);
  assert.ok(Math.abs(sel.length - ref.REF_USED_SECONDS) < 1e-6);
  assert.ok(Math.abs(sel.start - 19.9) < 1e-6, `start=${sel.start}`);
});

test("file ngắn hơn đoạn mặc định thì chọn cả file", () => {
  const sel = ref.bestSelection(clip(5), SR);
  assert.deepEqual(sel, { start: 0, length: 5 });
});

test("giới hạn đoạn chọn trong file và trong 3–15 giây", () => {
  assert.deepEqual(ref.clampSelection({ start: 50, length: 10 }, 55), {
    start: 45,
    length: 10,
  });
  assert.deepEqual(ref.clampSelection({ start: -4, length: 10 }, 55), {
    start: 0,
    length: 10,
  });
  assert.equal(
    ref.clampSelection({ start: 0, length: 60 }, 120).length,
    ref.REF_MAX_SECONDS
  );
  assert.equal(
    ref.clampSelection({ start: 0, length: 1 }, 120).length,
    ref.REF_MIN_SECONDS
  );
  // File ngắn hơn mức tối thiểu: lấy cả file, không âm.
  assert.deepEqual(ref.clampSelection({ start: 1, length: 3 }, 2), {
    start: 0,
    length: 2,
  });
});

test("dạng sóng lấy biên độ đỉnh từng khoảng", () => {
  const s = new Float32Array([0, 0.2, -0.9, 0.1, 0.3, 0]);
  assert.deepEqual(
    Array.from(ref.computePeaks(s, 3)).map((v) => +v.toFixed(2)),
    [0.2, 0.9, 0.3]
  );
  assert.equal(ref.computePeaks(new Float32Array(0), 10).length, 10);
});

test("WAV chứa đúng đoạn chọn, mono 16-bit", async () => {
  const s = new Float32Array(SR * 4);
  s.fill(0.25, SR, SR * 2); // giây thứ 2 có tiếng
  const blob = ref.encodeWav(s, SR, SR, SR * 2);
  const buf = new DataView(await blob.arrayBuffer());
  assert.equal(blob.size, 44 + SR * 2);
  assert.equal(buf.getUint16(22, true), 1); // mono
  assert.equal(buf.getUint32(24, true), SR);
  assert.equal(buf.getUint16(34, true), 16);
  assert.equal(buf.getInt16(44, true), Math.round(0.25 * 0x7f_ff - 0.5));
});

/** Bản thu micro webcam: ồn nền, tiếng click lúc bấm thu, tiếng nói ở giữa. */
function webcamClip() {
  const s = new Float32Array(Math.round(8.3 * SR));
  let seed = 7;
  const noise = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return (seed / 2_147_483_648 - 0.5) * 0.012; // ~ -45 dBFS, có mẫu > 0.01
  };
  for (let i = 0; i < s.length; i++) {
    s[i] = noise();
  }
  for (let i = Math.round(0.3 * SR); i < Math.round(0.31 * SR); i++) {
    s[i] = 0.4; // click 10 ms
  }
  for (let i = Math.round(1.3 * SR); i < Math.round(7.6 * SR); i++) {
    s[i] += 0.3 * Math.sin(i * 0.7);
  }
  return s;
}

test("bỏ ồn nền và tiếng click: đoạn mặc định bắt đầu ngay trước tiếng nói", () => {
  const sel = ref.bestSelection(webcamClip(), SR);
  assert.ok(Math.abs(sel.start - 1.2) < 0.05, `start=${sel.start}`);
  const end = sel.start + sel.length;
  assert.ok(Math.abs(end - 7.8) < 0.05, `end=${end}`);
});

test("không có tiếng nói thì chọn từ đầu file", () => {
  const sel = ref.bestSelection(new Float32Array(10 * SR), SR);
  assert.equal(sel.start, 0);
  assert.ok(Math.abs(sel.length - ref.REF_USED_SECONDS) < 0.25);
});

test("dời một mép giữ nguyên mép kia, trong giới hạn 3–15 giây", () => {
  const sel = { start: 0.3, length: 8 }; // 0.3–8.3 trong file 8.3 giây
  const moved = ref.moveSelectionEdge(sel, "start", 1.3, 8.3);
  assert.ok(Math.abs(moved.start - 1.3) < 1e-9, `start=${moved.start}`);
  assert.ok(Math.abs(moved.length - 7) < 1e-9, `length=${moved.length}`);
  // Mép đầu không vượt quá mép cuối trừ 3 giây.
  const tight = ref.moveSelectionEdge(sel, "start", 8, 8.3);
  assert.ok(
    Math.abs(tight.start - 5.3) < 1e-9 && Math.abs(tight.length - 3) < 1e-9
  );
  // Mép cuối giữ trong file và không quá 15 giây.
  assert.deepEqual(
    ref.moveSelectionEdge({ start: 2, length: 5 }, "end", 99, 60),
    {
      start: 2,
      length: 15,
    }
  );
  assert.equal(ref.moveSelectionEdge(sel, "end", 99, 8.3).length, 8);
});

/** Giả lập giọng nói: âm có nhịp lên xuống ~4 tiếng/giây, thêm vào ``s``. */
function speak(s, from, to, amp = 0.3) {
  for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) {
    const syllable = Math.abs(Math.sin((Math.PI * 4 * i) / SR));
    s[i] += amp * syllable * Math.sin(i * 0.7);
  }
}

test("bỏ nhạc dạo đầu, chọn đoạn nói sạch phía sau", () => {
  const s = new Float32Array(40 * SR);
  for (let i = 0; i < 12 * SR; i++) {
    s[i] = 0.2 * Math.sin(i * 0.4); // nhạc đều, không có khe lặng
  }
  speak(s, 2, 11, 0.2); // nói đè lên nhạc
  speak(s, 15, 18);
  speak(s, 18.5, 22);
  const sel = ref.bestSelection(s, SR);
  assert.ok(Math.abs(sel.start - 14.9) < 0.1, `start=${sel.start}`);
  assert.ok(Math.abs(sel.start + sel.length - 22.2) < 0.15);
});

test("bỏ câu nói vấp ngắn và câu vỡ tiếng", () => {
  const s = new Float32Array(30 * SR);
  speak(s, 1, 1.6);
  speak(s, 4, 11, 3); // quá to: vỡ tiếng
  for (let i = 0; i < s.length; i++) {
    s[i] = Math.max(-1, Math.min(1, s[i]));
  }
  speak(s, 15, 22);
  const sel = ref.bestSelection(s, SR);
  assert.ok(Math.abs(sel.start - 14.9) < 0.1, `start=${sel.start}`);
});

test("không cắt giữa cụm nói khi các cụm vượt quá 8 giây", () => {
  const s = new Float32Array(12 * SR);
  speak(s, 0.5, 3.5);
  speak(s, 4.1, 7.1);
  speak(s, 7.7, 10.7);
  const sel = ref.bestSelection(s, SR);
  assert.ok(Math.abs(sel.start - 0.4) < 0.1, `start=${sel.start}`);
  assert.ok(Math.abs(sel.start + sel.length - 7.3) < 0.15);
});

test("bản thu rất ngắn hoặc rỗng không làm hỏng việc chọn đoạn", () => {
  assert.equal(ref.bestSelection(new Float32Array(5), SR).start, 0);
  assert.equal(ref.bestSelection(new Float32Array(0), SR).length, 0);
});

test("ngừng lâu giữa hai câu thì lấy cả hai câu, không để khoảng lặng chiếm chỗ", () => {
  const s = new Float32Array(20 * SR);
  speak(s, 1, 4);
  speak(s, 7, 10.5);
  const sel = ref.bestSelection(s, SR);
  assert.ok(Math.abs(sel.start - 0.9) < 0.1, `start=${sel.start}`);
  assert.ok(Math.abs(sel.start + sel.length - 10.7) < 0.15);
});

test("tiếng bấm chuột lúc bắt đầu thu không bị tính là lời nói", () => {
  const s = new Float32Array(12 * SR);
  s.fill(0.4, 0.3 * SR, 0.5 * SR); // tiếng bấm, có đuôi vang 200 ms
  speak(s, 1.5, 4);
  speak(s, 7, 9.5);
  const sel = ref.bestSelection(s, SR);
  assert.ok(Math.abs(sel.start - 1.4) < 0.1, `start=${sel.start}`);
});

test("tiếng nền to lúc mới thu rồi nhỏ dần không bị tính là lời nói", () => {
  const s = new Float32Array(5 * SR);
  let seed = 7;
  for (let i = 0; i < s.length; i++) {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    const db = -47 - 18 * Math.min(1, i / (3.5 * SR));
    s[i] = 3.4 * (seed / 2_147_483_648 - 0.5) * 10 ** (db / 20);
  }
  speak(s, 1.4, 2.9, 0.15);
  const sel = ref.bestSelection(s, SR);
  assert.ok(Math.abs(sel.start - 1.3) < 0.1, `start=${sel.start}`);
  const speech = ref.speechSecondsIn(ref.speechSpans(s, SR), sel);
  assert.ok(Math.abs(speech - 1.5) < 0.1, `speech=${speech}`);
});
