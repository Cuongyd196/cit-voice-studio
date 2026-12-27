// Bản dịch không được lệch với mã nguồn: thêm câu t("...") mà quên en.json thì người
// dùng tiếng Anh thấy tiếng Việt, và không có gì khác báo lỗi.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dirname, "..");
const VIETNAMESE = /[Ạ-ỹăâđêôơưĂÂĐÊÔƠƯàáèéìíòóùúýãõĩũÀÁÈÉÌÍÒÓÙÚÝÃÕĨŨ]/;
const PLACEHOLDER = /\{\d+\}/g;
// Không phải chữ giao diện: dữ liệu tiếng Việt cho máy đọc (tệp CSV, làm sạch văn bản…).
const DATA_FILES = new Set([
  "batch-parse.ts",
  "pronunciation-csv.ts",
  "script-samples.ts",
  "text-cleanup.ts",
  "text-tools.ts",
  "video-script.ts",
]);

const readJson = (file) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, "src/i18n", file), "utf8"));
const en = readJson("en.json");
const server = readJson("en-server.json");

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "i18n" ? [] : sourceFiles(file);
    }
    return file.endsWith(".ts") || file.endsWith(".tsx") ? [file] : [];
  });
}

/** Khoá của mọi t("...") và các câu tiếng Việt chưa bọc t(). */
function scan() {
  const keys = new Set();
  const unwrapped = [];
  for (const file of sourceFiles(path.join(ROOT, "src"))) {
    const name = path.basename(file);
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
    );
    const visit = (node) => {
      if (
        ts.isCallExpression(node) &&
        node.expression.getText() === "t" &&
        ts.isStringLiteralLike(node.arguments[0] ?? node)
      ) {
        keys.add(node.arguments[0].text);
        node.arguments.slice(1).forEach(visit);
        return;
      }
      const isText =
        ts.isStringLiteralLike(node) ||
        ts.isJsxText(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddleOrTemplateTail(node);
      if (isText && VIETNAMESE.test(node.text) && !DATA_FILES.has(name)) {
        unwrapped.push(`${name}: ${node.text.trim().slice(0, 80)}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return { keys, unwrapped };
}

const { keys, unwrapped } = scan();

test("mọi t() đều có bản tiếng Anh", () => {
  const missing = [...keys].filter((key) => !en[key]?.trim());
  assert.deepEqual(missing, []);
});

test("chữ tiếng Việt trên giao diện đều đã bọc t()", () => {
  // "Đa ngôn ngữ": chuỗi do máy chủ gửi, model-caps.tsx phải so nguyên văn.
  // draw-scene.ts: chuỗi mẫu để nạp đủ bộ chữ của phông, không hiện ra màn hình.
  assert.deepEqual(unwrapped.sort(), [
    "draw-scene.ts: Aa1 ăâđêôơư ạảấầẩẫậ ĂÂĐÊÔƠƯ",
    "model-caps.tsx: Đa ngôn ngữ",
  ]);
});

test("bản dịch giữ đủ các chỗ thay {0}, {1}…", () => {
  for (const [vi, text] of [...Object.entries(en), ...Object.entries(server)]) {
    assert.deepEqual(
      (text.match(PLACEHOLDER) ?? []).sort(),
      (vi.match(PLACEHOLDER) ?? []).sort(),
      vi
    );
  }
});
