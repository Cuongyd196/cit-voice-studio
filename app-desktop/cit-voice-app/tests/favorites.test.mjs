import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function load(file) {
  const source = await readFile(
    new URL(`../src/features/tts/${file}`, import.meta.url),
    "utf8"
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const code = outputText.replace(
    'import { t } from "@/i18n";',
    "const t = (text) => text;"
  );
  return import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );
}

const { markFavorites, favoritesFirst, toggleFavorite } =
  await load("favorites.ts");
const { groupVoices } = await load("voice-label.ts");

const voices = [
  { id: "a", name: "A", gender: "female" },
  { id: "b", name: "B", gender: "male" },
  { id: "c", name: "C", isCloned: true },
  { id: "d", name: "D", gender: "female" },
];
const ids = (list) => list.map((v) => v.id).join("");

test("bấm lần nữa thì bỏ yêu thích, giữ giọng của mô hình khác", () => {
  const once = toggleFavorite(["af_heart"], "b");
  assert.deepEqual(once, ["af_heart", "b"]);
  assert.deepEqual(toggleFavorite(once, "b"), ["af_heart"]);
});

test("gắn cờ không đổi thứ tự và không sửa danh sách gốc", () => {
  const marked = markFavorites(voices, ["d", "khong-co"]);
  assert.equal(ids(marked), "abcd");
  assert.deepEqual(
    marked.map((v) => Boolean(v.favorite)),
    [false, false, false, true]
  );
  assert.equal(voices[3].favorite, undefined);
});

test("giọng yêu thích lên đầu, còn lại giữ thứ tự gốc", () => {
  assert.equal(ids(favoritesFirst(voices, ["d", "b"])), "bdac");
  assert.equal(ids(favoritesFirst(voices, [])), "abcd");
});

test("ô chọn giọng: nhóm yêu thích đứng đầu, không giọng nào lặp lại", () => {
  const groups = groupVoices(markFavorites(voices, ["c", "d"]));
  assert.equal(groups[0].label, "Giọng yêu thích");
  assert.equal(ids(groups[0].voices), "cd");
  assert.equal(ids(groups.flatMap((g) => g.voices)).length, voices.length);
  assert.notEqual(groupVoices(voices)[0].label, "Giọng yêu thích");
});
