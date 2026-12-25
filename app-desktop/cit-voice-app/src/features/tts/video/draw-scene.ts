import { artworkSvg, VIEW } from "./artwork";
import type { VideoScene } from "./types";

// Vẽ một cảnh lên canvas. Khung xem trước, ảnh thu nhỏ và video xuất ra đều đi qua
// drawScene, nên xem thế nào thì xuất ra đúng thế ấy.

const HEADING_FONT = "'Be Vietnam Pro', 'Inter Variable', sans-serif";
const TEXT_FONT = "'Inter Variable', 'Segoe UI', sans-serif";
const INK = "#073d50";
const TAG_INK = "#106476";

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

async function toPicture(
  source: CanvasImageSource,
  width: number,
  height: number,
  size: PictureSize
): Promise<Picture> {
  // Hình SVG phóng to thoải mái; ảnh chụp thì không phóng quá cỡ gốc.
  const isVector = source instanceof HTMLImageElement;
  const scale = MAX_SIDE[size] / Math.max(width, height);
  const ratio = isVector ? scale : Math.min(1, scale);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * ratio));
  canvas.height = Math.max(1, Math.round(height * ratio));
  const context = canvas.getContext("2d");
  if (context) {
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  }
  return { height: canvas.height, image: canvas, width: canvas.width };
}

async function loadArtwork(
  scene: VideoScene,
  portrait: boolean,
  size: PictureSize
): Promise<Picture> {
  const { width, height } = portrait ? VIEW.portrait : VIEW.landscape;
  const image = new Image(width, height);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(artworkSvg(scene.art, portrait))}`;
  await image.decode();
  return toPicture(image, width, height, size);
}

async function loadPhoto(url: string, size: PictureSize): Promise<Picture> {
  // fetch chứ không dùng <img src>: khi chạy dev khác gốc, ảnh <img> làm canvas bị
  // khoá, không mã hoá được video.
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const bitmap = await createImageBitmap(await response.blob());
  try {
    return await toPicture(bitmap, bitmap.width, bitmap.height, size);
  } finally {
    bitmap.close();
  }
}

/** Hình nền của cảnh: ảnh người dùng (``imageUrl``) hoặc hình minh hoạ. */
export function loadPicture(
  scene: VideoScene,
  portrait: boolean,
  size: PictureSize,
  imageUrl: string | null
): Promise<Picture> {
  const key = `${size}|${imageUrl ?? `${scene.art}|${portrait}`}`;
  const known = cache.get(key);
  if (known) {
    // Đưa về cuối: Map xoá theo thứ tự thêm vào.
    cache.delete(key);
    cache.set(key, known);
    return known;
  }
  const loading = imageUrl
    ? loadPhoto(imageUrl, size)
    : loadArtwork(scene, portrait, size);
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
  for (const word of text.trim().split(/\s+/)) {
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
      return { lines, size };
    }
  }
}

function drawBackground(
  context: Context,
  scene: VideoScene,
  portrait: boolean,
  picture: Picture | null
): void {
  const { width, height } = portrait ? VIEW.portrait : VIEW.landscape;
  if (!picture || scene.image) {
    const gradient = context.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, "#efe7d2");
    gradient.addColorStop(1, "#ffffff");
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
  if (!picture) {
    return;
  }
  // Ảnh của người dùng giữ nguyên tỷ lệ, không cắt: trang chiếu có chữ sát mép.
  const scale = Math.min(width / picture.width, height / picture.height);
  const w = picture.width * scale;
  const h = picture.height * scale;
  context.drawImage(picture.image, (width - w) / 2, (height - h) / 2, w, h);
}

function drawHeading(
  context: Context,
  scene: VideoScene,
  portrait: boolean
): void {
  const { width } = portrait ? VIEW.portrait : VIEW.landscape;
  const hasScenery = !scene.image && scene.art !== "plain";
  const x = portrait ? width / 2 : 63;
  const maxWidth = portrait ? 456 : hasScenery ? 560 : 834;
  const line = (text: string, y: number) => {
    // Chữ nằm trên ảnh, hoặc xuống tới rặng cây của hình minh hoạ: viền trắng cho rõ.
    if (scene.image || (hasScenery && !portrait && y > 185)) {
      context.strokeText(text, x, y);
    }
    context.fillText(text, x, y);
  };
  context.textAlign = portrait ? "center" : "left";
  context.textBaseline = "alphabetic";
  context.lineJoin = "round";
  context.lineWidth = 6;
  context.strokeStyle = "#ffffff";

  let y = portrait ? 92 : 65;
  if (scene.tag.trim()) {
    context.fillStyle = TAG_INK;
    const { lines } = fit(
      context,
      scene.tag.toUpperCase(),
      (size) => `700 ${size}px ${TEXT_FONT}`,
      { from: 19, maxLines: 1, maxWidth, to: 12 }
    );
    line(lines.join(" "), y);
  }
  context.fillStyle = INK;
  y += 10;
  if (scene.title.trim()) {
    const font = (value: number) => `700 ${value}px ${HEADING_FONT}`;
    // Khung ngang ít chỗ phía trên: thu chữ về một dòng trước, dài quá mới xuống dòng.
    const oneLine = { from: 70, maxLines: 1, maxWidth, to: 38 };
    let heading = fit(
      context,
      scene.title,
      font,
      portrait ? { from: 62, maxLines: 3, maxWidth, to: 26 } : oneLine
    );
    if (heading.lines.length > 1 && !portrait) {
      heading = fit(context, scene.title, font, {
        from: hasScenery ? 44 : 70,
        maxLines: 2,
        maxWidth,
        to: 26,
      });
    }
    const { lines, size } = heading;
    for (const [index, text] of lines.entries()) {
      y += index === 0 ? size : size * 1.2;
      line(text, y);
    }
    y += size * 0.2;
  }
  if (scene.desc.trim()) {
    const { lines, size } = fit(
      context,
      scene.desc,
      (value) => `500 ${value}px ${TEXT_FONT}`,
      { from: 26, maxLines: 2, maxWidth, to: 18 }
    );
    y += 6;
    for (const text of lines) {
      y += size * 1.25;
      line(text, y);
    }
  }
}

function drawCaption(context: Context, caption: string, portrait: boolean) {
  const { width, height } = portrait ? VIEW.portrait : VIEW.landscape;
  const { lines, size } = fit(
    context,
    caption,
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

/** Vẽ cảnh kín canvas. ``caption`` rỗng thì không có khung phụ đề. */
export function drawScene(
  canvas: HTMLCanvasElement,
  scene: VideoScene,
  options: { caption: string; picture: Picture | null; portrait: boolean }
): void {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) {
    return;
  }
  const view = options.portrait ? VIEW.portrait : VIEW.landscape;
  const scale = canvas.width / view.width;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.imageSmoothingQuality = "high";
  drawBackground(context, scene, options.portrait, options.picture);
  drawHeading(context, scene, options.portrait);
  if (options.caption) {
    drawCaption(context, options.caption, options.portrait);
  }
}
