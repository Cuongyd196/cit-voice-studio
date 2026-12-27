import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Nhập kịch bản: file người dùng tự gõ, câu trả lời của AI và văn bản thường đều phải
// ra đúng cảnh. Đọc sai là giọng đọc luôn cả tên mục, hoặc mất lời.
const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const load = async (path) => {
  const { outputText } = ts.transpileModule(await read(path), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return import(
    `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
  );
};
const {
  headline,
  MAX_SCRIPT,
  matchImages,
  parseScript,
  sceneContents,
  splitText,
} = await load("../src/features/tts/video/video-script.ts");
const { buildPrompt, SAMPLES } = await load(
  "../src/features/tts/video/script-samples.ts"
);
const scripts = (text) => parseScript(text).scenes.map((scene) => scene.script);
const titles = (text) => parseScript(text).scenes.map((scene) => scene.title);

test("kịch bản có định dạng: đủ mọi mục", () => {
  const result = parseScript(`Video: Bài 1
Khung: dọc
Phụ đề: không

Cảnh 1
Nhãn: Mở đầu
Tiêu đề: Xin chào
Mô tả: Dòng một
dòng hai
Ảnh: bia.png
Nền: Xanh đậm
Bố cục: ảnh bên trái
Chuyển cảnh: đẩy ngang
Lời đọc: Câu một.
Câu hai.

Câu ba.

Cảnh 2: Kết thúc
Thời lượng: 4 giây`);
  assert.equal(result.name, "Bài 1");
  assert.equal(result.portrait, true);
  assert.equal(result.captions, false);
  assert.equal(result.structured, true);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.scenes[0], {
    background: "#1e3a5f",
    desc: "Dòng một\ndòng hai",
    image: "bia.png",
    layout: "before",
    script: "Câu một.\nCâu hai.\n\nCâu ba.",
    tag: "Mở đầu",
    title: "Xin chào",
    transition: "push",
  });
  assert.equal(result.scenes[1].title, "Kết thúc");
  assert.equal(result.scenes[1].hold, 4);
});

test("câu trả lời của AI: Markdown, khối mã, lời chào, mốc giờ", () => {
  const markdown = `Dưới đây là kịch bản của bạn:

## **Cảnh 1: Mở đầu (0:00 - 0:05)**
- **Lời đọc:** "Chào các bạn!"
- **Âm thanh:** nhạc vui
tiếng vỗ tay

---
### Cảnh 2 (5 giây)
* **Tiêu đề:** Ý chính
* **LỜI THOẠI (giọng nữ):** Đây là ý chính.`;
  const result = parseScript(markdown);
  assert.deepEqual(
    result.scenes.map(({ script, title }) => [title, script]),
    [
      ["Mở đầu", "Chào các bạn!"],
      ["Ý chính", "Đây là ý chính."],
    ]
  );
  assert.deepEqual(result.warnings, [
    { field: "Âm thanh", kind: "ignored", scene: 1, value: "nhạc vui" },
  ]);

  const fenced = parseScript(
    "Đây nhé:\n```text\nVideo: A\n\nCảnh 1\nLời đọc: Một.\n```\nBạn cần sửa gì không?"
  );
  assert.equal(fenced.name, "A");
  assert.deepEqual(
    fenced.scenes.map((scene) => scene.script),
    ["Một."]
  );
});

test("gõ thiếu dấu, chữ tổ hợp, xuống dòng Windows, tên mục tiếng Anh", () => {
  assert.deepEqual(
    scripts("\uFEFFCANH 1\r\nLoi doc: Một.\r\n\r\ncanh 2\r\nLOI DOC: Hai."),
    ["Một.", "Hai."]
  );
  assert.deepEqual(scripts("Cảnh 1\nLời đọc: Một.".normalize("NFD")), [
    "Một.".normalize("NFC"),
  ]);
  const english = parseScript(
    "Frame: portrait\nScene 1 - Hello\nVoice-over: Hi.\nBackground: Navy"
  );
  assert.equal(english.portrait, true);
  assert.equal(english.scenes[0].title, "Hello");
  assert.equal(english.scenes[0].background, "#1e3a5f");
});

test("không ghi Cảnh 1, 2: gặp tiêu đề mới là sang cảnh mới", () => {
  const text = `Video: A
Tiêu đề: Một
Lời đọc: Lời một.
Nhãn: Phần hai
Tiêu đề: Hai
Lời đọc: Lời hai.`;
  assert.deepEqual(titles(text), ["Một", "Hai"]);
  assert.equal(parseScript(text).scenes[1].tag, "Phần hai");
});

test("lời đọc có dấu hai chấm không bị tưởng là mục", () => {
  assert.deepEqual(
    scripts(
      "Cảnh 1\nLời đọc: Có hai cách.\nCách một: đi bộ.\nCảnh 2 người đi."
    ),
    ["Có hai cách.\nCách một: đi bộ.\nCảnh 2 người đi."]
  );
});

test("giá trị lạ thì báo và dùng mặc định", () => {
  const result = parseScript(
    "Khung: vuông\nCảnh 1\nTiêu đề: A\nNền: cầu vồng\nChuyển cảnh: xoay tròn"
  );
  assert.deepEqual(
    result.warnings.map(({ field, scene, value }) => [scene, field, value]),
    [
      [0, "Khung", "vuông"],
      [1, "Nền", "cầu vồng"],
      [1, "Chuyển cảnh", "xoay tròn"],
    ]
  );
  assert.equal(result.portrait, false);
  assert.equal(result.scenes[0].background, undefined);
  assert.equal(
    parseScript("Cảnh 1\nTiêu đề: A\nNền: #ABCDEF").scenes[0].background,
    "#abcdef"
  );
});

test("văn bản thường: mỗi đoạn một cảnh, dòng ngắn là tiêu đề", () => {
  const result = parseScript(`Ghi chú: bản nháp
Nước rất cần cho cơ thể. Mỗi ngày nên uống đủ.

Uống khi nào

Hãy uống ngay khi thấy khát.

Mẹo nhỏ
Đặt bình nước trên bàn.`);
  assert.equal(result.structured, false);
  assert.deepEqual(
    result.scenes.map(({ script, title }) => [title, script]),
    [
      ["Ghi chú: bản nháp", "Nước rất cần cho cơ thể. Mỗi ngày nên uống đủ."],
      ["Uống khi nào", "Hãy uống ngay khi thấy khát."],
      ["Mẹo nhỏ", "Đặt bình nước trên bàn."],
    ]
  );
  assert.deepEqual(scripts("Câu một.\nCâu hai."), ["Câu một.", "Câu hai."]);
  assert.deepEqual(scripts("Chỉ một dòng"), ["Chỉ một dòng"]);
  assert.deepEqual(scripts(" \n\n "), []);
});

test("đoạn dài được chia theo câu, không mất chữ nào", () => {
  const long = Array.from({ length: 40 }, (_, i) => `Đây là câu số ${i}.`).join(
    " "
  );
  const parts = scripts(long);
  assert.ok(parts.length > 1);
  assert.ok(parts.every((part) => part.length <= 320));
  assert.equal(parts.join(" "), long);
  const narration = parseScript(
    `Cảnh 1\nTiêu đề: A\nLời đọc: ${long.repeat(6)}`
  );
  assert.ok(narration.scenes.length > 1);
  assert.ok(
    narration.scenes.every(
      ({ script, title }) => script.length <= MAX_SCRIPT && title === "A"
    )
  );
  assert.equal(splitText("a".repeat(25), 10).join("").length, 25);
});

test("chữ lên hình lấy từ lời đọc khi không có tiêu đề", () => {
  assert.equal(headline("[cười] Chào bạn. Hôm nay vui."), "Chào bạn");
  assert.equal(headline("Bạn khỏe không? Tôi khỏe."), "Bạn khỏe không?");
  const long = headline(`${"từ ".repeat(40)}cuối.`);
  assert.ok(long.length <= 60 && long.endsWith("…"));
  const [content] = sceneContents(parseScript("Một câu ngắn.").scenes, [false]);
  assert.equal(content.title, "Một câu ngắn");
  const [picture] = sceneContents(parseScript("Một câu ngắn.").scenes, [true]);
  assert.equal(picture.title, "");
  assert.equal(picture.layout, "full");
});

test("ghép ảnh theo tên ghi trong kịch bản rồi theo số cảnh", () => {
  const scenes = ["Bìa.PNG", "", "cầu vồng", ""].map((image) => ({ image }));
  const files = [
    "canh-03.jpg",
    "bia.png",
    "2.webp",
    "9.png",
    "IMG 2024 12.png",
  ].map((name) => ({ name }));
  const { images, unused } = matchImages(scenes, files);
  assert.deepEqual(
    images.map((file) => file?.name ?? null),
    ["bia.png", "2.webp", "canh-03.jpg", null]
  );
  assert.deepEqual(
    unused.map((file) => file.name),
    ["9.png", "IMG 2024 12.png"]
  );
});

test("mọi màu, bố cục, chuyển cảnh trên giao diện đều ghi được trong kịch bản", async () => {
  const inspector = await read("../src/features/tts/video/SceneInspector.tsx");
  const en = JSON.parse(await read("../src/i18n/en.json"));
  const part = (from, to) =>
    inspector.slice(inspector.indexOf(from), inspector.indexOf(to));
  const groups = [
    ["Nền", "Background", part("const BACKGROUNDS", "const LAYOUT_NAME")],
    ["Bố cục", "Layout", part("const LAYOUT_NAME", "const TRANSITION_NAME")],
    [
      "Chuyển cảnh",
      "Transition",
      part("const TRANSITION_NAME", "const MOTION_NAME"),
    ],
  ];
  for (const [vi, english, code] of groups) {
    const names = [...code.matchAll(/t\("([^"]+)"\)/g)].map(
      (match) => match[1]
    );
    assert.ok(names.length >= 6, vi);
    for (const name of names) {
      for (const line of [`${vi}: ${name}`, `${english}: ${en[name]}`]) {
        assert.deepEqual(
          parseScript(`Cảnh 1\nTiêu đề: A\n${line}`).warnings,
          [],
          line
        );
      }
    }
  }
});

test("kịch bản mẫu và định dạng trong câu lệnh AI đọc lại được", () => {
  for (const language of ["vi", "en"]) {
    for (const id of ["lesson", "short"]) {
      const result = parseScript(SAMPLES[language][id]);
      assert.deepEqual(result.warnings, []);
      assert.equal(result.scenes.length, 5);
      assert.equal(result.portrait, id === "short");
      assert.ok(result.name);
      assert.ok(result.scenes.every(({ script, title }) => script && title));
    }
    const prompt = buildPrompt(language, {
      portrait: true,
      scenes: 7,
      topic: "Trà",
    });
    assert.match(prompt, /Trà/);
    assert.match(prompt, /7/);
    const format = parseScript(prompt.slice(prompt.lastIndexOf("\nVideo:")));
    assert.deepEqual(format.warnings, []);
    assert.equal(format.portrait, true);
    assert.equal(format.scenes[0].background, "#1e3a5f");
    // Mọi màu và chuyển cảnh câu lệnh cho phép đều phải dùng được.
    for (const [field, list] of [
      ["Nền", /(?:Nền|Background)[^:\n]*: ([^\n]+)\./.exec(prompt)[1]],
      [
        "Chuyển cảnh",
        /(?:Chuyển cảnh|Transition)[^:\n]*: ([^\n]+)\./.exec(prompt)[1],
      ],
    ]) {
      for (const name of list.split(", ")) {
        assert.deepEqual(
          parseScript(`Cảnh 1\nTiêu đề: A\n${field}: ${name}`).warnings,
          [],
          name
        );
      }
    }
  }
});
