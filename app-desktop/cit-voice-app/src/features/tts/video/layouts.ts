import type { VideoScene } from "./types";

// Màu nền và bố cục của cảnh. Chỉ tính toán, không đụng tới canvas: draw-scene.ts vẽ.

/** Khung vẽ gốc; mọi toạ độ của cảnh tính theo khung này. */
export const VIEW = {
  landscape: { height: 540, width: 960 },
  portrait: { height: 960, width: 540 },
};

export const DEFAULT_BACKGROUND = "#f6eddc";

/** Bố cục cho cảnh chỉ có chữ; cái đầu là mặc định. */
export const TEXT_LAYOUTS = ["center", "left", "card", "band"] as const;
/** Bố cục cho cảnh có ảnh. "before"/"after": ảnh đứng trước/sau chữ, nên là trái/phải
 *  ở khung ngang và trên/dưới ở khung dọc. */
export const IMAGE_LAYOUTS = [
  "full",
  "cover",
  "before",
  "after",
  "split",
  "photo",
] as const;

export type TextLayout = (typeof TEXT_LAYOUTS)[number];
export type ImageLayout = (typeof IMAGE_LAYOUTS)[number];
export type LayoutId = TextLayout | ImageLayout;

export const layoutsFor = (hasImage: boolean): readonly LayoutId[] =>
  hasImage ? IMAGE_LAYOUTS : TEXT_LAYOUTS;

/** Bố cục thật sự dùng để vẽ: thêm hay bỏ ảnh thì bố cục cũ có thể không còn hợp. */
export function layoutOf(scene: VideoScene): LayoutId {
  const layouts = layoutsFor(Boolean(scene.image));
  return layouts.includes(scene.layout) ? scene.layout : layouts[0];
}

/** Cảnh có chữ để hiện hay không, chưa xét đang bật hay tắt. */
export const hasWords = (scene: VideoScene) =>
  [scene.tag, scene.title, scene.desc].some((text) => text.trim() !== "");

/** Chữ có được hiện không. "Nguyên ảnh" không chừa chỗ cho chữ, nên chữ chỉ đè lên
 *  ảnh khi người dùng tự bật. Cảnh không có ảnh thì luôn hiện. */
export const textShown = (scene: VideoScene) =>
  !scene.image || (scene.showText ?? layoutOf(scene) !== "full");

export const hasText = (scene: VideoScene) =>
  hasWords(scene) && textShown(scene);

/** Phần thay đổi khi đặt ảnh vào cảnh: đang có chữ thì để ảnh cạnh chữ, không che. */
export function withImage(
  scene: VideoScene,
  image: string
): Partial<VideoScene> {
  if (scene.image) {
    return { image };
  }
  return { image, layout: hasWords(scene) ? "after" : "full" };
}

/** Dự án lưu từ bản có hình minh hoạ dựng sẵn: chưa có màu nền và bố cục. */
export function upgradeScene(
  saved: VideoScene & { art?: unknown }
): VideoScene {
  const { art: _, ...scene } = saved;
  return {
    ...scene,
    background: scene.background ?? DEFAULT_BACKGROUND,
    layout: scene.layout ?? (scene.image ? "full" : "center"),
  };
}

export const DARK_INK = "#04222d";
export const LIGHT_INK = "#ffffff";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.040_45 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** Màu chữ dễ đọc hơn trên nền này. */
export const inkOn = (background: string) =>
  contrast(DARK_INK, background) >= contrast(LIGHT_INK, background)
    ? DARK_INK
    : LIGHT_INK;

export interface Box {
  height: number;
  width: number;
  x: number;
  y: number;
}

export interface Plan {
  align: "center" | "left";
  /** Chỗ đặt ảnh; không có ở bố cục chỉ có chữ. */
  image?: Box;
  text: Box;
  vertical: "bottom" | "middle" | "top";
}

/** Vị trí ảnh và chữ. ``captions``: cảnh có phụ đề, chừa chỗ ở dưới cho khung phụ đề. */
export function planScene(
  scene: VideoScene,
  portrait: boolean,
  captions: boolean
): Plan {
  const { width, height } = portrait ? VIEW.portrait : VIEW.landscape;
  const frame: Box = { height, width, x: 0, y: 0 };
  const side = portrait ? 42 : 60;
  const top = portrait ? 72 : 46;
  const bottom = captions ? height * (portrait ? 0.8 : 0.735) : height - top;
  const inner: Box = {
    height: bottom - top,
    width: width - side * 2,
    x: side,
    y: top,
  };
  const layout = layoutOf(scene);
  const alone = !hasText(scene);
  // Chia đôi phần trong lề: nửa trước và nửa sau, cách nhau ``gap``.
  const halves = (share: number, gap: number): [Box, Box] => {
    if (portrait) {
      const first = (inner.height - gap) * share;
      return [
        { ...inner, height: first },
        {
          ...inner,
          height: inner.height - gap - first,
          y: inner.y + first + gap,
        },
      ];
    }
    const first = (inner.width - gap) * share;
    return [
      { ...inner, width: first },
      { ...inner, width: inner.width - gap - first, x: inner.x + first + gap },
    ];
  };
  const beside = portrait ? "center" : "left";

  switch (layout) {
    case "full":
      return { align: beside, image: frame, text: inner, vertical: "top" };
    case "cover":
      return { align: "left", image: frame, text: inner, vertical: "bottom" };
    case "before": {
      const [image, text] = halves(portrait ? 0.6 : 0.54, 36);
      return {
        align: beside,
        image: alone ? inner : image,
        text,
        vertical: portrait ? "top" : "middle",
      };
    }
    case "after": {
      const [text, image] = halves(portrait ? 0.4 : 0.46, 36);
      return {
        align: beside,
        image: alone ? inner : image,
        text,
        vertical: portrait ? "bottom" : "middle",
      };
    }
    case "split": {
      if (portrait) {
        const cut = height * 0.5;
        return {
          align: "left",
          image: alone ? frame : { ...frame, height: cut },
          text: { ...inner, height: bottom - cut - 36, y: cut + 36 },
          vertical: "top",
        };
      }
      const cut = width * 0.48;
      return {
        align: "left",
        image: alone ? frame : { ...frame, width: width - cut, x: cut },
        text: { ...inner, width: cut - side - 36 },
        vertical: "middle",
      };
    }
    case "photo": {
      const [first, second] = halves(portrait ? 0.62 : 0.44, 44);
      const [image, text] = portrait ? [first, second] : [second, first];
      return {
        align: beside,
        image: alone ? inner : image,
        text,
        vertical: portrait ? "top" : "middle",
      };
    }
    case "left":
      return {
        align: "left",
        text: { ...inner, width: inner.width - 34, x: inner.x + 34 },
        vertical: "middle",
      };
    case "card": {
      const pad = portrait ? 34 : 60;
      return {
        align: "center",
        text: {
          height: inner.height - 72,
          width: inner.width - pad * 2,
          x: inner.x + pad,
          y: inner.y + 36,
        },
        vertical: "middle",
      };
    }
    case "band":
      return {
        align: beside,
        text: { ...inner, height: inner.height - 72, y: inner.y + 36 },
        vertical: "middle",
      };
    default:
      return { align: "center", text: inner, vertical: "middle" };
  }
}
