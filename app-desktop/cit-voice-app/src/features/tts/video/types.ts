export type ArtId = "hills" | "vapor" | "clouds" | "rain" | "sunset" | "plain";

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
  art: ArtId;
  desc: string;
  /** Số giây hiện cảnh khi không có lời thuyết minh. */
  hold: number;
  id: string;
  /** Tên file ảnh trong dự án; có thì hiện ảnh thay cho hình minh hoạ. */
  image?: string;
  /** Tên hiện trong danh sách khi cảnh không có tiêu đề ("Trang 3"). */
  label?: string;
  script: string;
  speed: number;
  tag: string;
  title: string;
  voice?: SceneVoice;
  voiceId: string;
}

export interface VideoProject {
  captions: boolean;
  id: string;
  name: string;
  portrait: boolean;
  scenes: VideoScene[];
}

export interface VideoProjectSummary {
  id: string;
  name: string;
  portrait: boolean;
  scene_count: number;
  updated_at: number;
}
