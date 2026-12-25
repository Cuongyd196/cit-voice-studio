import { useCallback, useEffect, useRef, useState } from "react";
import type { VideoProject } from "./types";
import { saveVideoProject } from "./video-api";

const SAVE_DELAY_MS = 500;
export type SaveState = "saved" | "saving" | "error";

/** Dự án đang mở, tự lưu xuống ổ đĩa sau mỗi lần sửa. */
export function useVideoProject(
  apiUrl: string,
  onError: (error: unknown) => void
) {
  const [project, setProject] = useState<VideoProject | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  // Việc chạy lâu (tạo giọng, xuất video) đọc bản mới nhất ở đây, không phải bản lúc
  // bắt đầu: trong khi chờ, người dùng vẫn sửa cảnh khác.
  const projectRef = useRef<VideoProject | null>(null);
  const savedRef = useRef<VideoProject | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  const load = useCallback((next: VideoProject | null) => {
    projectRef.current = next;
    savedRef.current = next;
    setProject(next);
    setSaveState("saved");
  }, []);

  const update = useCallback(
    (change: (current: VideoProject) => VideoProject) => {
      if (projectRef.current) {
        projectRef.current = change(projectRef.current);
        setProject(projectRef.current);
      }
    },
    []
  );

  /** Lưu ngay phần chưa lưu; false là lưu hỏng, đừng bỏ dự án đang mở. Các lần lưu
   *  xếp hàng, bản cũ không ghi đè bản mới. */
  const flush = useCallback(
    (keepalive = false): Promise<boolean> => {
      const result = queueRef.current.then(async () => {
        const current = projectRef.current;
        if (!current || current === savedRef.current) {
          return true;
        }
        try {
          await saveVideoProject(apiUrl, current, keepalive);
          savedRef.current = current;
          if (projectRef.current === current) {
            setSaveState("saved");
          }
          return true;
        } catch (error) {
          setSaveState("error");
          onError(error);
          return false;
        }
      });
      queueRef.current = result;
      return result;
    },
    [apiUrl, onError]
  );

  useEffect(() => {
    if (!project || project === savedRef.current) {
      return;
    }
    setSaveState("saving");
    const timer = setTimeout(() => flush(), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [flush, project]);

  // Đóng app trong lúc chờ lưu.
  useEffect(() => {
    const save = () => {
      flush(true);
    };
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, [flush]);

  return { flush, load, project, projectRef, saveState, update };
}
