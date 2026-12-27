import type { MotionId, TransitionId } from "./effects";
import type { LayoutId } from "./layouts";

/** Một câu phụ đề, giây tính từ đầu file giọng (hoặc đầu cảnh, tuỳ chỗ dùng). */
export interface Cue {
  end: number;
  start: number;
  text: string;
}

/** Giọng đã tạo của một cảnh. ``key`` ghi lại lời, giọng, tốc độ lúc tạo: khác với
 *  cảnh hiện tại nghĩa là phải tạo lại. */
export interface SceneVoice {
  cues: Cue[];
  duration: number;
  file: string;
  key: string;
}

export interface VideoScene {
  /** Màu nền dạng "#rrggbb". */
  background: string;
  desc: string;
  /** Số giây hiện cảnh khi không có lời thuyết minh. */
  hold: number;
  id: string;
  /** Tên file ảnh trong dự án. */
  image?: string;
  /** Kịch bản gợi ý nên dùng ảnh gì; hiện khi cảnh chưa có ảnh. */
  imageHint?: string;
  /** Tên hiện trong danh sách khi cảnh không có tiêu đề ("Trang 3"). */
  label?: string;
  layout: LayoutId;
  /** Ảnh phóng hay thu dần trong lúc hiện cảnh. */
  motion?: MotionId;
  script: string;
  /** Hiện nhãn, tiêu đề, mô tả trên hình; bỏ trống là theo bố cục (textShown). */
  showText?: boolean;
  speed: number;
  tag: string;
  title: string;
  /** Hiệu ứng chuyển từ cảnh trước sang cảnh này. */
  transition?: TransitionId;
  voice?: SceneVoice;
  voiceId: string;
}

/** Nhạc nền của cả video. */
export interface VideoMusic {
  file: string;
  /** Tên file gốc, để hiện ra. */
  name: string;
  /** Độ to khi không có giọng đọc, 0 đến 1. */
  volume: number;
}

export interface VideoProject {
  captions: boolean;
  id: string;
  music?: VideoMusic | null;
  name: string;
  portrait: boolean;
  scenes: VideoScene[];
}

export interface VideoProjectSummary {
  /** Dung lượng trên ổ đĩa, gồm cả ảnh và giọng. */
  bytes: number;
  id: string;
  name: string;
  portrait: boolean;
  scene_count: number;
  updated_at: number;
  /** Số video đã xuất đang nằm trong thư mục dự án. */
  videos: number;
}
