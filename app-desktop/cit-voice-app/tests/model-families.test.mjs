import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Bản hiện sẵn trên thẻ mô hình: chọn sai thì người dùng tải nhầm vài trăm MB.
const source = await readFile(
  new URL("../src/features/tts/model-families.ts", import.meta.url),
  "utf8"
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const { bestVariant, buildCards, matchesFilter, shownVariant } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

const families = [
  {
    id: "bambu",
    variants: [
      { id: "cpu", name: "CPU" },
      { id: "fp16", name: "GPU nhẹ" },
      { id: "full", name: "GPU đầy đủ" },
    ],
  },
  { id: "rong", variants: [{ id: "khong-co", name: "CPU" }] },
];
const card = ({ gpu = true, downloaded = [] } = {}) =>
  buildCards(
    families,
    ["cpu", "fp16", "full"].map((id) => ({
      id,
      compatible: id === "cpu" || gpu,
      device: id === "cpu" ? "cpu" : "cuda",
      downloaded: downloaded.includes(id),
      supports_cloning: false,
    }))
  );
const shown = (c, options) =>
  shownVariant(c, { current: null, filter: "all", ...options }).model.id;

test("bỏ nhóm không có mô hình nào", () => {
  assert.equal(card().length, 1);
});

test("có GPU thì đề xuất bản GPU nhẹ, không có thì bản CPU", () => {
  assert.equal(bestVariant(card()[0]).model.id, "fp16");
  assert.equal(bestVariant(card({ gpu: false })[0]).model.id, "cpu");
});

test("vừa chọn > đang dùng > đề xuất", () => {
  const [c] = card();
  assert.equal(shown(c), "fp16");
  assert.equal(shown(c, { current: "full" }), "full");
  assert.equal(shown(c, { current: "full", picked: "cpu" }), "cpu");
});

test("lọc Đã tải thì hiện bản đã tải", () => {
  const [c] = card({ downloaded: ["cpu"] });
  assert.equal(shown(c, { filter: "downloaded" }), "cpu");
  assert.equal(matchesFilter(c, "downloaded"), true);
  assert.equal(matchesFilter(card()[0], "downloaded"), false);
  assert.equal(matchesFilter(c, "cloning"), false);
});
