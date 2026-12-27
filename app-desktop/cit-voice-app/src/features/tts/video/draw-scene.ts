import { transitionOf, zoomAt } from "./effects";
import {
  type Box,
  DARK_INK,
  hasText,
  inkOn,
  LIGHT_INK,
  layoutOf,
  type Plan,
  planScene,
  VIEW,
} from "./layouts";
import type { VideoScene } from "./types";

// Vẽ một cảnh lên canvas. Khung xem trước, ảnh thu nhỏ và video xuất ra đều đi qua
// drawFrame, nên xem thế nào thì xuất ra đúng thế ấy.

const HEADING_FONT = "'Be Vietnam Pro', 'Inter Variable', sans-serif";
const TEXT_FONT = "'Inter Variable', 'Segoe UI', sans-serif";

export interface Picture {
  height: number;
  image: CanvasImageSource;
  width: number;
}

export type PictureSize = "full" | "thumb";
const MAX_SIDE: Record<PictureSize, number> = { full: 1920, thumb: 360 };
// Ảnh cỡ lớn chiếm ~8 MB mỗi tấm: chỉ giữ vài tấm gần nhất.
const FULL_CACHE = 4;

const cache = new Map<string, Promise<Picture>>();

async function loadPhoto(url: string, size: PictureSize): Promise<Picture> {
  // fetch chứ không dùng <img src>: khi chạy dev khác gốc, ảnh <img> làm canvas bị
  // khoá, không mã hoá được video.
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const ratio = Math.min(
      1,
      MAX_SIDE[size] / Math.max(bitmap.width, bitmap.height)
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext("2d");
    if (context) {
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    }
    return { height: canvas.height, image: canvas, width: canvas.width };
  } finally {
    bitmap.close();
  }
}

/** Ảnh của cảnh, đã thu về cỡ cần dùng. */
export function loadPicture(url: string, size: PictureSize): Promise<Picture> {
  const key = `${size}|${url}`;
  const known = cache.get(key);
  if (known) {
    // Đưa về cuối: Map xoá theo thứ tự thêm vào.
    cache.delete(key);
    cache.set(key, known);
    return known;
  }
  const loading = loadPhoto(url, size);
  cache.set(key, loading);
  loading.catch(() => cache.delete(key));
  const full = [...cache.keys()].filter((item) => item.startsWith("full|"));
  for (const old of full.slice(0, -FULL_CACHE)) {
    cache.delete(old);
  }
  return loading;
}

let fonts: Promise<unknown> | null = null;

/** Canvas không tự đợi phông: chưa nạp thì chữ vẽ ra bằng phông khác. Phông chia theo
 *  bộ chữ, nên phải nêu cả chữ thường lẫn chữ có dấu. */
export function loadFonts(): Promise<unknown> {
  const sample = "Aa1 ăâđêôơư ạảấầẩẫậ ĂÂĐÊÔƠƯ";
  fonts ??= Promise.all([
    document.fonts.load("700 40px 'Be Vietnam Pro'", sample),
    document.fonts.load("500 20px 'Inter Variable'", sample),
  ]).catch(() => undefined);
  return fonts;
}

type Context = CanvasRenderingContext2D;

function wrap(context: Context, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  // Xuống dòng do người dùng gõ thì giữ nguyên, kể cả dòng trống.
  const [first, ...rest] = text.trim().split(/\r?\n/);
  if (rest.length > 0) {
    return [first, ...rest].flatMap((part) =>
      part.trim() ? wrap(context, part, maxWidth) : [""]
    );
  }
  for (const word of first.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  return line ? [...lines, line] : lines;
}

/** Chia đều các dòng để dòng cuối không trơ một chữ, giữ nguyên số dòng. */
function balance(
  context: Context,
  text: string,
  lines: string[],
  maxWidth: number
): string[] {
  let best = lines;
  for (let width = maxWidth * 0.95; width > maxWidth / 2; width *= 0.95) {
    const next = wrap(context, text, width);
    if (
      next.length !== lines.length ||
      next.some((line) => context.measureText(line).width > width)
    ) {
      break;
    }
    best = next;
  }
  return best;
}

/** Cỡ chữ lớn nhất mà chữ còn vừa ``maxLines`` dòng. */
function fit(
  context: Context,
  text: string,
  font: (size: number) => string,
  box: { from: number; maxLines: number; maxWidth: number; to: number }
): { lines: string[]; size: number } {
  for (let size = box.from; ; size -= 2) {
    context.font = font(size);
    const lines = wrap(context, text, box.maxWidth);
    const fits =
      lines.length <= box.maxLines &&
      lines.every((line) => context.measureText(line).width <= box.maxWidth);
    if (fits || size - 2 < box.to) {
      return {
        lines:
          lines.length > 1
            ? balance(context, text, lines, box.maxWidth)
            : lines,
        size,
      };
    }
  }
}

/** Đổ bóng cho hình vẽ trong ``draw``. Bóng không co giãn theo khung vẽ nên phải tự
 *  nhân, không thì bản 1080p và ảnh thu nhỏ có bóng khác nhau. */
function withShadow(context: Context, draw: () => void): void {
  const scale = context.getTransform().a;
  context.save();
  context.shadowColor = "rgb(4 20 30 / 28%)";
  context.shadowBlur = 26 * scale;
  context.shadowOffsetY = 8 * scale;
  draw();
  context.restore();
}

/** Khung giữ nguyên tỷ lệ ảnh, nằm giữa ``box``. */
function contain(picture: Picture, box: Box): Box {
  const scale = Math.min(
    box.width / picture.width,
    box.height / picture.height
  );
  const width = picture.width * scale;
  const height = picture.height * scale;
  return {
    height,
    width,
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
  };
}

/** Ảnh đặt vào cảnh: lấy phần nào của ảnh, vẽ vào đâu, viền và góc ra sao. */
interface PlacedPhoto {
  /** Góc nghiêng, độ. */
  angle: number;
  /** Bề dày viền trắng. */
  border: number;
  dest: Box;
  picture: Picture;
  radius: number;
  shadow: boolean;
  source: Box;
}

function placePhoto(
  scene: VideoScene,
  picture: Picture,
  box: Box
): PlacedPhoto {
  const layout = layoutOf(scene);
  const { height, width } = picture;
  const whole = {
    angle: 0,
    border: 0,
    dest: contain(picture, box),
    picture,
    radius: 0,
    shadow: false,
    source: { height, width, x: 0, y: 0 },
  };
  if (layout === "cover" || layout === "split") {
    // Phủ kín khung, cắt đều hai bên phần ảnh thừa.
    const scale = Math.max(box.width / width, box.height / height);
    const source = { height: box.height / scale, width: box.width / scale };
    return {
      ...whole,
      dest: box,
      source: {
        ...source,
        x: (width - source.width) / 2,
        y: (height - source.height) / 2,
      },
    };
  }
  if (layout === "full") {
    // Giữ nguyên tỷ lệ, không cắt: trang chiếu có chữ sát mép.
    return whole;
  }
  if (layout === "photo") {
    const room = 26; // chừa chỗ cho viền trắng và phần góc nhô ra khi nghiêng
    return {
      ...whole,
      angle: 3,
      border: 12,
      dest: contain(picture, {
        height: box.height - room * 2,
        width: box.width - room * 2,
        x: box.x + room,
        y: box.y + room,
      }),
      shadow: true,
    };
  }
  return { ...whole, radius: 14, shadow: true };
}

/** Vẽ ``draw`` trong hệ toạ độ nghiêng theo ảnh. */
function tilted(
  context: Context,
  { angle, dest }: PlacedPhoto,
  draw: () => void
): void {
  const x = dest.x + dest.width / 2;
  const y = dest.y + dest.height / 2;
  context.save();
  context.translate(x, y);
  context.rotate((angle * Math.PI) / 180);
  context.translate(-x, -y);
  draw();
  context.restore();
}

/** Bóng đổ và viền trắng sau ảnh. */
function drawBacking(
  context: Context,
  photo: PlacedPhoto,
  background: string
): void {
  if (!photo.shadow) {
    return;
  }
  const { border, dest, radius } = photo;
  tilted(context, photo, () =>
    withShadow(context, () => {
      context.fillStyle = border > 0 ? "#ffffff" : background;
      context.beginPath();
      context.roundRect(
        dest.x - border,
        dest.y - border,
        dest.width + border * 2,
        dest.height + border * 2,
        radius
      );
      context.fill();
    })
  );
}

/** Ảnh phóng ``zoom`` lần từ giữa, không tràn ra ngoài khung của nó. */
function drawPhoto(context: Context, photo: PlacedPhoto, zoom: number): void {
  const { dest, picture, radius, source } = photo;
  const width = source.width / zoom;
  const height = source.height / zoom;
  tilted(context, photo, () => {
    if (radius > 0) {
      context.beginPath();
      context.roundRect(dest.x, dest.y, dest.width, dest.height, radius);
      context.clip();
    }
    context.drawImage(
      picture.image,
      source.x + (source.width - width) / 2,
      source.y + (source.height - height) / 2,
      width,
      height,
      dest.x,
      dest.y,
      dest.width,
      dest.height
    );
  });
}

interface TextLine {
  font: string;
  gap: number;
  height: number;
  size: number;
  text: string;
}

interface TextBlock {
  height: number;
  lines: TextLine[];
  tag: { height: number; text: string; textSize: number; width: number } | null;
}

const TAG_GAP = 12;

/** Xếp nhãn, tiêu đề và mô tả vừa khung chữ; tiêu đề nhỏ dần tới khi đủ chỗ. */
function layText(
  context: Context,
  scene: VideoScene,
  box: Box,
  maxLines: number
): TextBlock {
  let tag: TextBlock["tag"] = null;
  if (scene.tag.trim()) {
    const { lines, size } = fit(
      context,
      scene.tag.toUpperCase(),
      (value) => `700 ${value}px ${TEXT_FONT}`,
      { from: 17, maxLines: 1, maxWidth: box.width - 28, to: 9 }
    );
    const text = lines.join(" ");
    tag = {
      height: size * 1.8,
      text,
      textSize: size,
      width: context.measureText(text).width + size * 1.6,
    };
  }
  // Người dùng tự xuống nhiều dòng thì không ép về 6 dòng, chỉ thu nhỏ khi hết chỗ.
  const descLines = Math.max(6, scene.desc.trim().split("\n").length + 2);
  const block = (from: number): TextBlock => {
    const lines: TextLine[] = [];
    const add = (
      text: string,
      font: (size: number) => string,
      lineHeight: number,
      gap: number,
      limits: { from: number; maxLines: number; to: number }
    ) => {
      if (!text.trim()) {
        return;
      }
      const found = fit(context, text, font, {
        ...limits,
        maxWidth: box.width,
      });
      for (const [index, line] of found.lines.entries()) {
        lines.push({
          font: font(found.size),
          gap: index === 0 && lines.length > 0 ? gap : 0,
          height: found.size * lineHeight,
          size: found.size,
          text: line,
        });
      }
    };
    add(scene.title, (size) => `700 ${size}px ${HEADING_FONT}`, 1.22, 0, {
      from,
      maxLines,
      to: 20,
    });
    add(scene.desc, (size) => `500 ${size}px ${TEXT_FONT}`, 1.35, 10, {
      from: Math.round(Math.min(26, from * 0.62)),
      maxLines: descLines,
      to: 14,
    });
    const height =
      lines.reduce((sum, line) => sum + line.gap + line.height, 0) +
      (tag ? tag.height + (lines.length > 0 ? TAG_GAP : 0) : 0);
    return { height, lines, tag };
  };
  let size = box.width > 600 ? 68 : 54;
  let result = block(size);
  while (result.height > box.height && size > 20) {
    size -= 4;
    result = block(size);
  }
  return result;
}

function drawTextBlock(
  context: Context,
  block: TextBlock,
  plan: Plan,
  top: number,
  colors: { halo: string | null; ink: string }
): void {
  const { align, text: box } = plan;
  const x = align === "center" ? box.x + box.width / 2 : box.x;
  let y = top;
  context.textBaseline = "alphabetic";
  if (block.tag) {
    const { height, text, textSize, width } = block.tag;
    const left = align === "center" ? x - width / 2 : x;
    context.fillStyle = colors.ink;
    context.beginPath();
    context.roundRect(left, y, width, height, height / 2);
    context.fill();
    context.fillStyle = inkOn(colors.ink);
    context.font = `700 ${textSize}px ${TEXT_FONT}`;
    context.textAlign = "center";
    context.fillText(text, left + width / 2, y + height / 2 + textSize * 0.36);
    y += height + TAG_GAP;
  }
  context.textAlign = align;
  context.lineJoin = "round";
  context.lineWidth = 6;
  for (const line of block.lines) {
    context.font = line.font;
    y += line.gap;
    const baseline = y + line.height / 2 + line.size * 0.36;
    if (colors.halo) {
      context.strokeStyle = colors.halo;
      context.strokeText(line.text, x, baseline);
    }
    context.fillStyle = colors.ink;
    context.fillText(line.text, x, baseline);
    y += line.height;
  }
}

function drawHeading(
  context: Context,
  scene: VideoScene,
  portrait: boolean,
  plan: Plan
): void {
  if (!hasText(scene)) {
    return;
  }
  const layout = layoutOf(scene);
  const { text: box, vertical } = plan;
  const block = layText(
    context,
    scene,
    box,
    layout === "full" && !portrait ? 2 : 4
  );
  const spare = Math.max(0, box.height - block.height);
  const shift = { bottom: spare, middle: spare / 2, top: 0 }[vertical];
  const top = box.y + shift;
  let ink = inkOn(scene.background);
  let halo: string | null = null;

  if (layout === "full") {
    // Chữ nằm đè lên ảnh: viền màu ngược lại cho rõ.
    halo = inkOn(ink);
  } else if (layout === "cover") {
    ink = LIGHT_INK;
    // Chỉ làm tối phần sau chữ, phía trên giữ nguyên màu ảnh.
    const { height, width } = portrait ? VIEW.portrait : VIEW.landscape;
    const from = Math.max(0, top - 130);
    const shade = context.createLinearGradient(0, from, 0, height);
    const textAt = (top - from) / (height - from);
    shade.addColorStop(0, "rgb(4 20 30 / 0%)");
    shade.addColorStop(textAt, "rgb(4 20 30 / 62%)");
    shade.addColorStop(1, "rgb(4 20 30 / 90%)");
    context.fillStyle = shade;
    context.fillRect(0, from, width, height - from);
  } else if (layout === "left") {
    context.fillStyle = ink;
    context.beginPath();
    context.roundRect(box.x - 34, top, 8, block.height, 4);
    context.fill();
  } else if (layout === "card") {
    ink = DARK_INK;
    const pad = portrait ? 34 : 60;
    withShadow(context, () => {
      context.fillStyle = "#ffffff";
      context.beginPath();
      context.roundRect(
        box.x - pad,
        top - 36,
        box.width + pad * 2,
        block.height + 72,
        22
      );
      context.fill();
    });
  } else if (layout === "band") {
    const { width } = portrait ? VIEW.portrait : VIEW.landscape;
    context.fillStyle = ink;
    context.fillRect(0, top - 32, width, block.height + 64);
    ink = inkOn(ink);
  }
  drawTextBlock(context, block, plan, top, { halo, ink });
}

function drawCaption(context: Context, caption: string, portrait: boolean) {
  const { width, height } = portrait ? VIEW.portrait : VIEW.landscape;
  const { lines, size } = fit(
    context,
    caption.replace(/\s+/g, " "),
    (value) => `600 ${value}px ${TEXT_FONT}`,
    {
      from: portrait ? 26 : 25,
      maxLines: 2,
      maxWidth: width * (portrait ? 0.84 : 0.8),
      to: 16,
    }
  );
  const lineHeight = size * 1.35;
  const textWidth = Math.max(
    ...lines.map((text) => context.measureText(text).width)
  );
  const boxWidth = textWidth + size * 1.5;
  const boxHeight = lines.length * lineHeight + size * 0.6;
  const top = height * 0.92 - boxHeight;
  context.fillStyle = "rgb(12 32 53 / 89%)";
  context.beginPath();
  context.roundRect((width - boxWidth) / 2, top, boxWidth, boxHeight, 12);
  context.fill();
  context.fillStyle = "#ffffff";
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const [index, text] of lines.entries()) {
    context.fillText(
      text,
      width / 2,
      top + size * 0.3 + lineHeight * (index + 0.5) + size * 0.04
    );
  }
}

/** Một cảnh tại một thời điểm. */
export interface Shot {
  picture: Picture | null;
  /** Cảnh đã chạy được bao nhiêu phần, 0 đến 1: ảnh phóng dần theo đó. */
  progress: number;
  scene: VideoScene;
}

export interface FrameOptions {
  /** Câu phụ đề đang hiện; rỗng thì không vẽ khung phụ đề. */
  caption: string;
  /** Dự án bật phụ đề: chừa sẵn chỗ, chữ không nhảy khi câu phụ đề hiện ra. */
  captions: boolean;
  /** Đã chuyển được bao nhiêu từ ``previous`` sang cảnh này; 1 là xong. */
  mix: number;
  portrait: boolean;
  previous: Shot | null;
  /** Vẽ liên tục nhiều khung của cùng một cảnh: giữ lại phần không đổi. */
  reuse: boolean;
}

/** Phần đứng yên của cảnh: nền ở dưới ảnh, chữ ở trên ảnh. */
interface Layers {
  key: string;
  over: HTMLCanvasElement;
  photo: PlacedPhoto | null;
  picture: Picture | null;
  scene: VideoScene;
  under: HTMLCanvasElement;
}

// Xếp chữ và đổ bóng tốn thời gian hơn hẳn chép ảnh; hai cảnh lúc chuyển là đủ dùng.
const KEPT_LAYERS = 3;
let kept: Layers[] = [];

const viewOf = (portrait: boolean) =>
  portrait ? VIEW.portrait : VIEW.landscape;

/** Khung vẽ có toạ độ theo VIEW, cỡ thật bằng ``width`` × ``height``. */
function prepare(
  canvas: HTMLCanvasElement,
  portrait: boolean,
  alpha: boolean
): Context {
  const context = canvas.getContext("2d", { alpha });
  if (!context) {
    throw new Error("canvas 2d");
  }
  const scale = canvas.width / viewOf(portrait).width;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.imageSmoothingQuality = "high";
  return context;
}

function newCanvas({ height, width }: { height: number; width: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Vẽ một cảnh, không phụ đề, kín ``canvas``. */
function drawShot(
  canvas: HTMLCanvasElement,
  { picture, progress, scene }: Shot,
  { captions, portrait, reuse }: FrameOptions
): void {
  const context = prepare(canvas, portrait, false);
  const zoom = zoomAt(scene, progress);
  const plan = planScene(
    scene,
    portrait,
    captions && scene.script.trim() !== ""
  );
  const place = () =>
    picture && plan.image ? placePhoto(scene, picture, plan.image) : null;
  const drawUnder = (target: Context, photo: PlacedPhoto | null) => {
    const view = viewOf(portrait);
    target.fillStyle = scene.background;
    target.fillRect(0, 0, view.width, view.height);
    if (photo) {
      drawBacking(target, photo, scene.background);
    }
  };
  if (!reuse) {
    const photo = place();
    drawUnder(context, photo);
    if (photo) {
      drawPhoto(context, photo, zoom);
    }
    drawHeading(context, scene, portrait, plan);
    return;
  }

  const key = `${canvas.width}x${canvas.height}|${captions}`;
  let layers = kept.find(
    (item) =>
      item.scene === scene && item.picture === picture && item.key === key
  );
  if (!layers) {
    const photo = place();
    const under = newCanvas(canvas);
    const over = newCanvas(canvas);
    drawUnder(prepare(under, portrait, false), photo);
    drawHeading(prepare(over, portrait, true), scene, portrait, plan);
    layers = { key, over, photo, picture, scene, under };
  }
  kept = [layers, ...kept.filter((item) => item !== layers)].slice(
    0,
    KEPT_LAYERS
  );
  const copy = (layer: HTMLCanvasElement) => {
    context.save();
    context.resetTransform();
    context.drawImage(layer, 0, 0);
    context.restore();
  };
  copy(layers.under);
  if (layers.photo) {
    drawPhoto(context, layers.photo, zoom);
  }
  copy(layers.over);
}

let scratch: [HTMLCanvasElement, HTMLCanvasElement] | null = null;

/** Ghép cảnh trước và cảnh này theo hiệu ứng chuyển cảnh. */
function drawTransition(
  canvas: HTMLCanvasElement,
  shot: Shot,
  previous: Shot,
  options: FrameOptions
): void {
  scratch ??= [newCanvas(canvas), newCanvas(canvas)];
  const [before, after] = scratch;
  const { height, width } = canvas;
  for (const layer of scratch) {
    if (layer.width !== width || layer.height !== height) {
      layer.width = width;
      layer.height = height;
    }
  }
  drawShot(before, previous, options);
  drawShot(after, shot, options);
  const context = prepare(canvas, options.portrait, false);
  const { mix } = options;
  context.save();
  context.resetTransform();
  switch (transitionOf(shot.scene)) {
    case "black":
      context.drawImage(mix < 0.5 ? before : after, 0, 0);
      context.globalAlpha = 1 - Math.abs(2 * mix - 1);
      context.fillStyle = "#000000";
      context.fillRect(0, 0, width, height);
      break;
    case "push":
      context.drawImage(before, -width * mix, 0);
      context.drawImage(after, width * (1 - mix), 0);
      break;
    case "wipe":
      context.drawImage(before, 0, 0);
      context.beginPath();
      context.rect(0, 0, width * mix, height);
      context.clip();
      context.drawImage(after, 0, 0);
      break;
    case "zoom": {
      const scale = 1 + 0.35 * mix;
      context.drawImage(
        before,
        (width * (1 - scale)) / 2,
        (height * (1 - scale)) / 2,
        width * scale,
        height * scale
      );
      context.globalAlpha = mix;
      context.drawImage(after, 0, 0);
      break;
    }
    default:
      context.drawImage(before, 0, 0);
      context.globalAlpha = mix;
      context.drawImage(after, 0, 0);
  }
  context.restore();
}

/** Vẽ một khung hình kín canvas: cảnh, hiệu ứng chuyển cảnh rồi phụ đề. */
export function drawFrame(
  canvas: HTMLCanvasElement,
  shot: Shot,
  options: FrameOptions
): void {
  const { caption, mix, portrait, previous } = options;
  if (previous && mix < 1) {
    drawTransition(canvas, shot, previous, options);
  } else {
    drawShot(canvas, shot, options);
  }
  if (caption) {
    drawCaption(prepare(canvas, portrait, false), caption, portrait);
  }
}
