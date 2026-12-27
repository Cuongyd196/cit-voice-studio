import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Bố cục cảnh của Tạo Video: ảnh và chữ không được đè nhau, lọt khỏi khung hay nằm
// dưới khung phụ đề, ở cả khung ngang lẫn dọc.
const source = await readFile(
  new URL("../src/features/tts/video/layouts.ts", import.meta.url),
  "utf8"
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const {
  contrast,
  DARK_INK,
  hasText,
  IMAGE_LAYOUTS,
  inkOn,
  layoutOf,
  planScene,
  TEXT_LAYOUTS,
  upgradeScene,
  VIEW,
  withImage,
} = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

const scene = (change = {}) => ({
  background: "#ffffff",
  desc: "",
  hold: 5,
  id: "a",
  layout: "center",
  script: "",
  speed: 1,
  tag: "",
  title: "Sự bay hơi",
  voiceId: "",
  ...change,
});
const cases = [false, true].flatMap((portrait) =>
  [false, true].flatMap((captions) => [
    ...TEXT_LAYOUTS.map((layout) => [scene({ layout }), portrait, captions]),
    ...IMAGE_LAYOUTS.map((layout) => [
      scene({ image: "x.png", layout }),
      portrait,
      captions,
    ]),
  ])
);

test("ảnh và chữ nằm trong khung, chữ không chạm phụ đề", () => {
  for (const [item, portrait, captions] of cases) {
    const name = `${item.layout} dọc=${portrait} phụ đề=${captions}`;
    const { height, width } = portrait ? VIEW.portrait : VIEW.landscape;
    const { image, text } = planScene(item, portrait, captions);
    for (const box of image ? [image, text] : [text]) {
      assert.ok(box.x >= 0 && box.y >= 0, name);
      assert.ok(box.x + box.width <= width + 1e-6, name);
      assert.ok(box.y + box.height <= height + 1e-6, name);
      assert.ok(box.width >= 200 && box.height >= 150, name);
    }
    if (captions) {
      // Khung phụ đề hai dòng cao nhất bắt đầu ở mốc này (xem drawCaption).
      const top = height * 0.92 - (portrait ? 86 : 83);
      assert.ok(text.y + text.height <= top, name);
    }
  }
});

test("bố cục cạnh nhau: ảnh không đè lên chữ", () => {
  for (const [item, portrait, captions] of cases) {
    if (!["before", "after", "split", "photo"].includes(item.layout)) {
      continue;
    }
    const { image, text } = planScene(item, portrait, captions);
    const apart =
      image.x + image.width <= text.x ||
      text.x + text.width <= image.x ||
      image.y + image.height <= text.y ||
      text.y + text.height <= image.y;
    assert.ok(apart, `${item.layout} dọc=${portrait}`);
  }
});

test("thêm hoặc bỏ ảnh thì luôn có bố cục hợp lệ", () => {
  assert.equal(layoutOf(scene({ layout: "photo" })), "center");
  assert.equal(layoutOf(scene({ image: "x.png", layout: "card" })), "full");
  assert.equal(withImage(scene(), "x.png").layout, "after");
  assert.equal(withImage(scene({ title: "" }), "x.png").layout, "full");
  assert.deepEqual(withImage(scene({ image: "x.png" }), "y.png"), {
    image: "y.png",
  });
});

test("Nguyên ảnh không để chữ đè lên ảnh, trừ khi người dùng tự bật", () => {
  const full = scene({ image: "x.png", layout: "full" });
  assert.equal(hasText(full), false);
  assert.equal(hasText({ ...full, showText: true }), true);
  for (const layout of IMAGE_LAYOUTS.filter((id) => id !== "full")) {
    assert.equal(hasText({ ...full, layout }), true);
    assert.equal(hasText({ ...full, layout, showText: false }), false);
  }
  // Không có ảnh mà ẩn chữ thì cảnh trống trơn.
  assert.equal(hasText(scene({ showText: false })), true);
  assert.equal(hasText(scene({ title: "" })), false);
});

test("dự án cũ mở được, giữ ảnh và lời", () => {
  const {
    background: _,
    layout: __,
    ...old
  } = scene({
    art: "hills",
    image: "x.png",
    script: "Lời giảng",
  });
  const now = upgradeScene(old);
  assert.equal(now.layout, "full");
  assert.match(now.background, /^#[0-9a-f]{6}$/);
  assert.equal(now.image, "x.png");
  assert.equal(now.script, "Lời giảng");
  assert.ok(!("art" in now));
  assert.deepEqual(upgradeScene(now), now);
});

test("chữ luôn đọc được trên mọi màu nền", () => {
  assert.equal(inkOn("#ffffff"), DARK_INK);
  assert.equal(inkOn("#16212e"), "#ffffff");
  const steps = Array.from({ length: 16 }, (_, i) => i.toString(16).repeat(2));
  for (const r of steps) {
    for (const g of steps) {
      for (const b of steps) {
        const hex = `#${r}${g}${b}`;
        assert.ok(contrast(inkOn(hex), hex) >= 4, hex);
      }
    }
  }
});
