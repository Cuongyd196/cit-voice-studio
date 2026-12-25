import type React from "react";
import { memo, useEffect, useRef } from "react";
import {
  drawScene,
  loadFonts,
  loadPicture,
  type PictureSize,
} from "./draw-scene";
import type { VideoScene } from "./types";

interface SceneCanvasProps {
  caption?: string;
  imageUrl: string | null;
  portrait: boolean;
  scene: VideoScene;
  size: PictureSize;
}

const LONG_SIDE: Record<PictureSize, number> = { full: 1280, thumb: 320 };

/** Một cảnh vẽ trên canvas, dùng cho khung xem trước và ảnh thu nhỏ. */
export const SceneCanvas: React.FC<SceneCanvasProps> = memo(
  ({ caption = "", imageUrl, portrait, scene, size }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const long = LONG_SIDE[size];
    const short = (long * 9) / 16;

    useEffect(() => {
      let current = true;
      const draw = async () => {
        await loadFonts();
        // Ảnh hỏng hoặc đã mất: vẫn hiện nền và chữ.
        const picture = await loadPicture(
          scene,
          portrait,
          size,
          imageUrl
        ).catch(() => null);
        if (current && canvasRef.current) {
          drawScene(canvasRef.current, scene, { caption, picture, portrait });
        }
      };
      draw();
      return () => {
        current = false;
      };
    }, [caption, imageUrl, portrait, scene, size]);

    return (
      <canvas
        height={portrait ? long : short}
        ref={canvasRef}
        width={portrait ? short : long}
      />
    );
  }
);
