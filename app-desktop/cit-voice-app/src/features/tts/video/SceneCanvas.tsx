import type React from "react";
import { memo, useEffect, useRef } from "react";
import {
  drawFrame,
  loadFonts,
  loadPicture,
  type PictureSize,
} from "./draw-scene";
import type { VideoScene } from "./types";

interface SceneCanvasProps {
  caption?: string;
  captions?: boolean;
  imageUrl: string | null;
  /** Đã chuyển được bao nhiêu từ ``previous`` sang cảnh này; 1 là xong. */
  mix?: number;
  portrait: boolean;
  previous?: { imageUrl: string | null; scene: VideoScene } | null;
  /** Cảnh đã chạy được bao nhiêu phần, 0 đến 1. */
  progress?: number;
  scene: VideoScene;
  size: PictureSize;
}

const LONG_SIDE: Record<PictureSize, number> = { full: 1280, thumb: 320 };

/** Một cảnh vẽ trên canvas, dùng cho khung xem trước và ảnh thu nhỏ. */
export const SceneCanvas: React.FC<SceneCanvasProps> = memo(
  ({
    caption = "",
    captions = false,
    imageUrl,
    mix = 1,
    portrait,
    previous = null,
    progress = 0,
    scene,
    size,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const long = LONG_SIDE[size];
    const short = (long * 9) / 16;
    const before = mix < 1 ? previous?.scene : undefined;
    const beforeUrl = previous?.imageUrl ?? null;

    useEffect(() => {
      let current = true;
      // Ảnh hỏng hoặc đã mất: vẫn hiện nền và chữ.
      const pictureOf = (url: string | null) =>
        url ? loadPicture(url, size).catch(() => null) : null;
      const draw = async () => {
        await loadFonts();
        const picture = await pictureOf(imageUrl);
        const shot = before && {
          picture: await pictureOf(beforeUrl),
          progress: 1,
          scene: before,
        };
        if (current && canvasRef.current) {
          drawFrame(
            canvasRef.current,
            { picture, progress, scene },
            {
              caption,
              captions,
              mix,
              portrait,
              previous: shot ?? null,
              reuse: size === "full",
            }
          );
        }
      };
      draw();
      return () => {
        current = false;
      };
    }, [
      before,
      beforeUrl,
      caption,
      captions,
      imageUrl,
      mix,
      portrait,
      progress,
      scene,
      size,
    ]);

    return (
      <canvas
        height={portrait ? long : short}
        ref={canvasRef}
        width={portrait ? short : long}
      />
    );
  }
);
