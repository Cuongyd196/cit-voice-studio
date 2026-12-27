import type { TransitionId } from "./effects";
import type { LayoutId } from "./layouts";
import type { VideoScene } from "./types";

// Đọc kịch bản dạng chữ (.txt hoặc dán vào) thành các cảnh. Chỉ xử lý chữ, không đụng
// giao diện. Bản mẫu và câu lệnh cho AI nằm ở script-samples.ts.
//
// Có định dạng: mỗi cảnh mở đầu bằng dòng "Cảnh 1", rồi các dòng "Tên mục: nội dung".
// Không có định dạng: mỗi đoạn văn thành một cảnh, câu đầu lên hình.

/** Ô lời thuyết minh của một cảnh nhận tối đa bấy nhiêu ký tự. */
export const MAX_SCRIPT = 3000;
/** Bằng giới hạn của máy chủ (MAX_SCENES trong apps/video_store.py). */
export const MAX_SCENES = 300;
/** Văn bản thường: đoạn dài hơn thì chia tiếp theo câu, khoảng 20 giây một cảnh. */
const PLAIN_SCENE_CHARS = 320;
const HEADLINE_CHARS = 60;
const MAX_HOLD = 60;

export interface ScriptScene {
  background?: string;
  desc: string;
  hold?: number;
  /** Tên file ảnh, hoặc lời gợi ý nên dùng ảnh gì. */
  image: string;
  layout?: LayoutId;
  script: string;
  tag: string;
  title: string;
  transition?: TransitionId;
}

/** Một dòng không dùng được; ``scene`` là 0 khi nằm ở phần đầu kịch bản. */
export interface ScriptWarning {
  field: string;
  kind: "ignored" | "unknown";
  scene: number;
  value: string;
}

export interface ParsedScript {
  captions: boolean;
  name: string;
  portrait: boolean;
  scenes: ScriptScene[];
  /** false: văn bản thường, cảnh do ứng dụng tự chia. */
  structured: boolean;
  warnings: ScriptWarning[];
}

type Field =
  | "background"
  | "captions"
  | "desc"
  | "frame"
  | "hold"
  | "ignored"
  | "image"
  | "layout"
  | "name"
  | "script"
  | "tag"
  | "title"
  | "transition";

/** Bỏ dấu, chữ hoa và dấu nối: "Lời đọc", "loi doc", "LỜI ĐỌC" là một. */
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[\s_-]+/g, " ")
    .trim();

const lookup = <T extends string>(table: Record<T, string>) =>
  new Map(
    (Object.entries(table) as [T, string][]).flatMap(([id, names]) =>
      names.split("|").map((name): [string, T] => [plain(name), id])
    )
  );

const FIELDS = lookup<Field>({
  background: "nền|màu nền|màu|background|background color|color",
  captions: "phụ đề|captions|caption|subtitles",
  desc: "mô tả|nội dung|phụ đề nhỏ|dòng phụ|chữ nhỏ|description|subtitle|text",
  frame: "khung|khung hình|tỷ lệ|tỉ lệ|frame|format|aspect ratio|size",
  hold: "thời lượng|thời gian|số giây|duration|time",
  ignored:
    "giọng|giọng đọc|nhạc|nhạc nền|âm thanh|âm nhạc|hiệu ứng âm thanh|ghi chú|lưu ý|máy quay|góc quay|music|sound|sound effect|sfx|note|notes|camera",
  image:
    "ảnh|hình|hình ảnh|gợi ý ảnh|gợi ý hình|gợi ý hình ảnh|minh họa|minh hoạ|image|picture|visual|visuals|image idea",
  layout: "bố cục|layout",
  name: "video|tên video|tên dự án|chủ đề|video title|project|topic",
  script:
    "lời đọc|lời thoại|lời bình|lời dẫn|lời thuyết minh|thuyết minh|lời giảng|script|narration|voice over|voiceover|voice",
  tag: "nhãn|thẻ|label|tag",
  title: "tiêu đề|tựa đề|tiêu đề cảnh|chữ lớn|title|heading|on screen text",
  transition: "chuyển cảnh|hiệu ứng|hiệu ứng chuyển cảnh|transition|effect",
});

// Tên màu, bố cục và chuyển cảnh trùng với tên hiện trong bảng chỉnh cảnh.
const COLORS = lookup({
  "#0f766e": "xanh ngọc|teal",
  "#16212e": "than|đen|charcoal|black",
  "#1e3a5f": "xanh đậm|xanh dương đậm|navy|dark blue",
  "#4c3a78": "tím|purple",
  "#7c2d3e": "đỏ rượu|đỏ|burgundy|wine|red",
  "#dbeafe": "xanh da trời|xanh dương|xanh nhạt|sky blue|light blue|blue",
  "#dff1ea": "xanh bạc hà|xanh lá|bạc hà|mint|mint green|green",
  "#f6eddc": "kem|cream",
  "#fde2d6": "hồng đào|hồng|cam|peach|pink|orange",
  "#fff0b8": "vàng nhạt|vàng|light yellow|pale yellow|yellow",
  "#ffffff": "trắng|white",
});
const LAYOUTS = lookup<LayoutId>({
  after: "ảnh bên phải|ảnh ở dưới|image right|image below",
  band: "dải màu|color band",
  before: "ảnh bên trái|ảnh ở trên|image left|image above",
  card: "thẻ trắng|white card",
  center: "chữ ở giữa|centered text",
  cover: "ảnh tràn khung|full-bleed image",
  full: "nguyên ảnh|whole image",
  left: "chữ bên trái|text left",
  photo: "ảnh nghiêng|tilted photo",
  split: "nửa khung|half frame",
});
const TRANSITIONS = lookup<TransitionId>({
  black: "qua màn đen|through black|fade through black|black",
  fade: "mờ dần|fade",
  none: "không|none",
  push: "đẩy ngang|push|slide",
  wipe: "quét ngang|wipe",
  zoom: "phóng tới|zoom|zoom in",
});
const FRAMES = lookup({
  landscape: "ngang|ngang 16:9|16:9|landscape|landscape 16:9|horizontal",
  portrait:
    "dọc|dọc 9:16|9:16|portrait|portrait 9:16|vertical|tiktok|shorts|reels",
});
const SWITCH = lookup({
  off: "không|tắt|no|off",
  on: "có|bật|yes|on",
});

const HEADING =
  /^\[?\s*(?:(?:ph[âa]n\s+)?c[ảa]nh|ph[âa]n\s+[đd]o[ạa]n|scene|slide|trang)\s*(?:s[ốo]\s*)?\d{1,3}(?:\s*\/\s*\d{1,3})?\s*\]?\s*(?:\([^)]*\)\s*)?(?:[:.|–—-]\s*(.*?))?\s*\]?$/iu;
const FIELD = /^([\p{L}\p{M}\s_-]{2,40}?)\s*(?:\([^)]*\)\s*)?[:：]\s*(.*)$/u;
/** Mốc giờ AI hay ghi kèm tên cảnh: "Mở đầu (0:00 - 0:05)". */
const TIME_NOTE = /\s*\([^()]*\d\s*(?:giây|phút|s|sec|:)[^()]*\)\s*$/iu;
const FENCE = /```[^\n]*\n([\s\S]*?)```/g;
const HOLD = /^(\d+(?:[.,]\d+)?)\s*(?:s|giây|sec|seconds?)?$/iu;
const HEX = /^#[0-9a-f]{6}$/i;
const EMPTY = /^(?:[-–—]+|\(?(?:không|không có|trống|none|n\/a)\)?)$/iu;
const RULE = /^[-=*_\s]{3,}$/;
const READING_TAG = /\[[^\]\n]*\]|<[a-z_]{1,20}>/giu;

const emptyScene = (): ScriptScene => ({
  desc: "",
  image: "",
  script: "",
  tag: "",
  title: "",
});

/** Bỏ dấu Markdown bọc quanh dòng, để "**Tiêu đề:** A" và "## Cảnh 1" đọc được. */
const withoutMarks = (line: string) =>
  line
    .replace(/\*\*|__/g, "")
    .replace(/^\s*(?:(?:#{1,6}|>|[-*•+])\s+)+/, "")
    .trim();

interface Entry {
  field: Field;
  label: string;
  value: string;
}

function readField(line: string): Entry | null {
  const match = FIELD.exec(line);
  const field = match && FIELDS.get(plain(match[1]));
  return match && field
    ? { field, label: match[1].trim(), value: match[2].trim() }
    : null;
}

/** Chia theo câu, mỗi phần không quá ``max`` ký tự; câu quá dài thì chia theo từ. */
export function splitText(text: string, max: number): string[] {
  if (text.length <= max) {
    return [text];
  }
  const pieces = text
    .split(/(?<=[.!?…]["”’)]*)\s+/)
    .flatMap((sentence) =>
      sentence.length <= max ? [sentence] : sentence.split(/\s+/)
    )
    .flatMap(
      (piece) => piece.match(new RegExp(`[\\s\\S]{1,${max}}`, "g")) ?? []
    );
  const parts: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const next = current ? `${current} ${piece}` : piece;
    if (next.length > max) {
      parts.push(current);
      current = piece;
    } else {
      current = next;
    }
  }
  return [...parts, current];
}

/** Dòng chữ lên hình lấy từ lời đọc, khi kịch bản không ghi tiêu đề. */
export function headline(script: string): string {
  const text = script.replace(READING_TAG, " ").replace(/\s+/g, " ").trim();
  const [sentence] = text.split(/(?<=[.!?…])\s/);
  if (sentence.length <= HEADLINE_CHARS) {
    return sentence.replace(/[.,;:]$/, "");
  }
  const [clause] = sentence.split(/[,;:]\s/);
  if (clause.length <= HEADLINE_CHARS) {
    return clause;
  }
  const cut = sentence.slice(0, HEADLINE_CHARS - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 1)).replace(/[.,;:]$/, "")}…`;
}

const isHeadline = (line: string) =>
  line.length <= 80 && !/[.!?…,;:]$/.test(line);

/** Văn bản thường: mỗi đoạn một cảnh, đoạn dài thì chia tiếp. Dòng ngắn không có dấu
 *  câu ở cuối là tiêu đề của đoạn ngay sau nó. */
function splitPlain(text: string): ScriptScene[] {
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").map(withoutMarks).filter(Boolean))
    .filter((lines) => lines.length > 0);
  // Không có dòng trống nào: mỗi dòng là một đoạn.
  const paragraphs =
    blocks.length === 1 ? blocks[0].map((line) => [line]) : blocks;
  const scenes: ScriptScene[] = [];
  let title = "";
  for (const [index, lines] of paragraphs.entries()) {
    const last = index === paragraphs.length - 1;
    if (isHeadline(lines[0]) && (lines.length > 1 || !(last || title))) {
      title = lines.shift() ?? "";
    }
    if (lines.length === 0) {
      continue;
    }
    for (const script of splitText(lines.join(" "), PLAIN_SCENE_CHARS)) {
      scenes.push({ ...emptyScene(), script, title });
      title = "";
    }
  }
  return scenes;
}

/** Bỏ dấu ngoặc kép bọc cả lời đọc. */
const unquote = (text: string) =>
  /^["“][^"“”]*["”]$/.test(text) ? text.slice(1, -1).trim() : text;

const tidy = (text: string) => text.replace(/\n{3,}/g, "\n\n").trim();

export function parseScript(source: string): ParsedScript {
  let text = source
    .replace(/^\uFEFF/, "")
    .normalize("NFC")
    .replace(/\r\n?/g, "\n");
  // AI thường bọc kịch bản trong khối mã, kèm lời chào ở ngoài: chỉ lấy phần trong khối.
  const fenced = [...text.matchAll(FENCE)].map((match) => match[1]).join("\n");
  text = fenced.trim() ? fenced : text.replace(/^```.*$/gm, "");
  const lines = text.split("\n");
  const hasHeadings = lines.some((line) => HEADING.test(withoutMarks(line)));
  // Văn bản thường cũng có thể có dòng "Ghi chú: ...": phải có tiêu đề hoặc lời đọc
  // mới coi là kịch bản có định dạng.
  const structured =
    hasHeadings ||
    lines.some((line) =>
      ["script", "title"].includes(readField(withoutMarks(line))?.field ?? "")
    );

  const result: ParsedScript = {
    captions: true,
    name: "",
    portrait: false,
    scenes: [],
    structured,
    warnings: [],
  };
  const loose: string[] = [];
  let seen = new Set<Field>();
  let current: "desc" | "ignored" | "script" | "title" = "script";

  const startScene = (title = ""): ScriptScene => {
    const scene = { ...emptyScene(), title };
    result.scenes.push(scene);
    seen = new Set();
    current = "script";
    return scene;
  };
  const warn = (kind: ScriptWarning["kind"], field: string, value: string) =>
    result.warnings.push({ field, kind, scene: result.scenes.length, value });
  const choose = <T>(table: Map<string, T>, label: string, value: string) => {
    const found = table.get(plain(value.replace(/[.()]/g, " ")));
    if (found === undefined && value) {
      warn("unknown", label, value);
    }
    return found;
  };

  const setHeader = ({ field, label, value }: Entry): boolean => {
    if (field === "name") {
      result.name = value;
    } else if (field === "frame") {
      result.portrait = choose(FRAMES, label, value) === "portrait";
    } else if (field === "captions") {
      result.captions = choose(SWITCH, label, value) !== "off";
    } else {
      return false;
    }
    return true;
  };

  const setSceneField = (
    scene: ScriptScene,
    { field, label, value }: Entry
  ) => {
    seen.add(field);
    current = "script";
    switch (field) {
      case "title":
        scene.title = value;
        current = "title";
        break;
      case "desc":
      case "captions": // "Phụ đề: ..." trong một cảnh là dòng chữ nhỏ trên hình
        scene.desc = value;
        current = "desc";
        break;
      case "script":
        scene.script = scene.script ? `${scene.script}\n${value}` : value;
        break;
      case "tag":
        scene.tag = value;
        break;
      case "image":
        scene.image = EMPTY.test(value) ? "" : value;
        break;
      case "background":
        scene.background = HEX.test(value)
          ? value.toLowerCase()
          : choose(COLORS, label, value);
        break;
      case "layout":
        scene.layout = choose(LAYOUTS, label, value);
        break;
      case "transition":
        scene.transition = choose(TRANSITIONS, label, value);
        break;
      case "hold": {
        const seconds = Number(HOLD.exec(value)?.[1].replace(",", "."));
        if (seconds) {
          scene.hold = Math.min(MAX_HOLD, Math.max(1, Math.round(seconds)));
        }
        break;
      }
      default:
        current = "ignored";
        warn("ignored", label, value);
    }
  };

  /** Không có dòng "Cảnh 1": gặp lại mục đã có, hay tiêu đề và nhãn đứng sau lời đọc,
   *  là sang cảnh mới. */
  const opensScene = (field: Field) =>
    !hasHeadings &&
    (seen.has(field) ||
      (seen.has("script") && (field === "title" || field === "tag")));

  const readEntry = (entry: Entry) => {
    const scene: ScriptScene | undefined =
      result.scenes[result.scenes.length - 1];
    if (!scene && setHeader(entry)) {
      return;
    }
    if (!scene && hasHeadings) {
      // Phần đầu kịch bản: "Tiêu đề: ..." là tên video.
      if (entry.field === "title") {
        result.name ||= entry.value;
      }
      return;
    }
    setSceneField(
      !scene || opensScene(entry.field) ? startScene() : scene,
      entry
    );
  };

  const readContinuation = (text: string) => {
    const scene: ScriptScene | undefined =
      result.scenes[result.scenes.length - 1];
    if (!scene) {
      loose.push(text);
    } else if (current !== "ignored" && (text || current === "script")) {
      const before = scene[current];
      const gap = current === "title" ? " " : "\n";
      scene[current] = before ? `${before}${gap}${text}` : text;
    }
  };

  for (const raw of lines) {
    const line = withoutMarks(raw);
    const heading = HEADING.exec(line);
    const entry = readField(line);
    if (heading) {
      startScene((heading[1] ?? "").replace(TIME_NOTE, "").trim());
    } else if (entry && structured) {
      readEntry(entry);
    } else if (!(entry && !loose.some((text) => text) && setHeader(entry))) {
      readContinuation(
        RULE.test(raw) ? "" : raw.replace(/\*\*|__/g, "").trim()
      );
    }
  }

  result.scenes = structured
    ? result.scenes
        .map((scene) => ({
          ...scene,
          desc: tidy(scene.desc),
          script: unquote(tidy(scene.script)),
          title: scene.title.trim(),
        }))
        .filter((scene) =>
          [scene.desc, scene.image, scene.script, scene.title].some(Boolean)
        )
        .flatMap((scene) =>
          // Lời quá dài cho một cảnh thì sang cảnh kế, giữ nguyên chữ trên hình.
          splitText(scene.script, MAX_SCRIPT).map((script) => ({
            ...scene,
            script,
          }))
        )
    : splitPlain(loose.join("\n"));
  return result;
}

const bareName = (name: string) =>
  plain(name.replace(/^.*[\\/]/, "").replace(/\.(?:png|jpe?g|webp)$/i, ""));
/** "3.png", "canh-3.jpg", "Cảnh 03.webp": ảnh của cảnh 3. */
const NUMBERED = /^\D*?0*(\d+)$/;

/** Ghép ảnh vào cảnh: theo tên ghi ở mục Ảnh trước, rồi theo số trong tên file. */
export function matchImages<T extends { name: string }>(
  scenes: Pick<ScriptScene, "image">[],
  files: T[]
): { images: (T | null)[]; unused: T[] } {
  const images: (T | null)[] = scenes.map(
    ({ image }) =>
      (image &&
        files.find((file) => bareName(file.name) === bareName(image))) ||
      null
  );
  const unused = files.filter((file) => {
    if (images.includes(file)) {
      return false;
    }
    const at = Number(NUMBERED.exec(bareName(file.name))?.[1]) - 1;
    if (images[at] !== null) {
      return true;
    }
    images[at] = file;
    return false;
  });
  return { images, unused };
}

const FIRST_BACKGROUND = "#1e3a5f";
const LAST_BACKGROUND = "#0f766e";
const MIDDLE_BACKGROUNDS = [
  "#dff1ea",
  "#fff0b8",
  "#dbeafe",
  "#fde2d6",
  "#f6eddc",
];
const MIDDLE_LAYOUTS: Record<"image" | "text", LayoutId[]> = {
  image: ["after", "before", "split", "photo"],
  text: ["left", "card", "band", "center"],
};

/** Nội dung cảnh để đưa vào dự án. Kịch bản không ghi màu, bố cục thì đổi luân phiên
 *  cho video đỡ đơn điệu: cảnh đầu và cảnh cuối nền đậm, các cảnh giữa nền sáng. */
export function sceneContents(
  scenes: ScriptScene[],
  hasImage: boolean[]
): Partial<VideoScene>[] {
  return scenes.map((scene, index) => {
    const first = index === 0;
    const last = index > 0 && index === scenes.length - 1;
    const kind = hasImage[index] ? "image" : "text";
    const wordless = !(scene.title || scene.desc || scene.tag);
    let layout: LayoutId = MIDDLE_LAYOUTS[kind][(index - 1 + 4) % 4];
    if (first) {
      layout = kind === "image" ? "cover" : "center";
    } else if (last && kind === "text") {
      layout = "card";
    }
    layout = scene.layout ?? (wordless && hasImage[index] ? "full" : layout);
    const middle = MIDDLE_BACKGROUNDS[(index + 4) % MIDDLE_BACKGROUNDS.length];
    const background = first
      ? FIRST_BACKGROUND
      : last
        ? LAST_BACKGROUND
        : middle;
    return {
      background: scene.background ?? background,
      desc: scene.desc,
      layout,
      motion: ["cover", "photo"].includes(layout) ? "in" : "none",
      script: scene.script,
      tag: scene.tag,
      title:
        scene.title ||
        (wordless && !hasImage[index] ? headline(scene.script) : ""),
      ...(scene.hold && { hold: scene.hold }),
      ...(scene.transition && { transition: scene.transition }),
      ...(scene.image && !hasImage[index] && { imageHint: scene.image }),
    };
  });
}
