import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/features/tts/scripts.ts", import.meta.url),
  "utf8"
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const { unreadableScripts } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`
);

test("báo đúng thứ tiếng chưa đọc được", () => {
  const base = ["vi", "en"];
  assert.deepEqual(unreadableScripts("Xin chào, café déjà vu", base), []);
  assert.deepEqual(unreadableScripts("Tôi học 中文", base), ["zh"]);
  assert.deepEqual(unreadableScripts("日本語です नमस्ते", base), ["ja", "hi"]);
  assert.deepEqual(unreadableScripts("中文", [...base, "zh"]), []);
});
