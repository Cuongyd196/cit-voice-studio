import { t } from "@/i18n";
import { DEFAULT_HOLD } from "./timeline";
import type { ArtId, VideoProject, VideoScene } from "./types";

export type TemplateId = "lesson" | "short" | "blank";

export const newSceneId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");

export function newScene(
  voiceId: string,
  content: Partial<VideoScene> = {}
): VideoScene {
  return {
    art: "plain",
    desc: "",
    hold: DEFAULT_HOLD,
    id: newSceneId(),
    script: "",
    speed: 1,
    tag: "",
    title: "",
    voiceId,
    ...content,
  };
}

type Row = [art: ArtId, title: string, desc: string, script: string];

const LESSON_TAG = t("Khoa học 4 • Bài 03");
const LESSON: Row[] = [
  [
    "hills",
    t("Vòng tuần hoàn của nước"),
    t("Nước trong tự nhiên đi đâu?"),
    t(
      "Các em có bao giờ tự hỏi vì sao nước mưa rơi xuống rồi lại trở về bầu trời?"
    ),
  ],
  [
    "vapor",
    t("Sự bay hơi"),
    t("Từ nước lỏng thành hơi nước"),
    t(
      "Ánh nắng làm ấm mặt hồ. Nước dần chuyển thành hơi nước và bay lên cao. Quá trình này gọi là sự bay hơi."
    ),
  ],
  [
    "clouds",
    t("Sự ngưng tụ"),
    t("Những đám mây hình thành"),
    t(
      "Lên cao, hơi nước gặp lạnh và ngưng tụ thành những giọt nước rất nhỏ. Nhiều giọt nước tụ lại thành mây."
    ),
  ],
  [
    "rain",
    t("Mưa rơi"),
    t("Nước trở về mặt đất"),
    t(
      "Trong mây, những giọt nước nhỏ kết hợp thành giọt lớn hơn. Khi đủ nặng, chúng rơi xuống thành mưa."
    ),
  ],
  [
    "sunset",
    t("Cùng ôn tập"),
    t("Điều gì xảy ra tiếp theo?"),
    t(
      "Nước mưa chảy về sông, hồ và biển. Các em hãy kể lại hành trình tiếp theo của một giọt nước nhé!"
    ),
  ],
];

const SHORT: Row[] = [
  [
    "sunset",
    t("Săn hoàng hôn"),
    t("Ba mẹo chụp bằng điện thoại"),
    t("Muốn giữ lại màu trời lúc hoàng hôn? Hãy thử ba mẹo sau."),
  ],
  [
    "hills",
    t("Đến sớm"),
    t("Chọn góc trước khi mặt trời lặn"),
    t("Hãy đến sớm để chọn vị trí có tầm nhìn thoáng."),
  ],
  [
    "clouds",
    t("Giảm sáng"),
    t("Giữ lại màu sắc của bầu trời"),
    t("Chạm vào vùng trời sáng, rồi giảm nhẹ độ sáng trên màn hình."),
  ],
  [
    "sunset",
    t("Thêm tiền cảnh"),
    t("Thử khung hình có bóng cây"),
    t("Đặt một bóng cây ở mép khung hình để tạo chiều sâu cho bức ảnh."),
  ],
];

export interface Template {
  cover: VideoScene;
  id: TemplateId;
  name: string;
  note: string;
}

const fromRow = (
  [art, title, desc, script]: Row,
  tag: string,
  voiceId: string
) => newScene(voiceId, { art, desc, script, tag, title });

export const TEMPLATES: Template[] = [
  {
    cover: fromRow(LESSON[1], LESSON_TAG, ""),
    id: "lesson",
    name: t("Bài giảng"),
    note: t("16:9 · 5 cảnh mẫu có lời giảng"),
  },
  {
    cover: fromRow(SHORT[0], t("Góc nhiếp ảnh"), ""),
    id: "short",
    name: t("Video ngắn"),
    note: t("9:16 · 4 cảnh chia sẻ mẹo"),
  },
  {
    cover: newScene("", { title: t("Tiêu đề mới") }),
    id: "blank",
    name: t("Dự án trống"),
    note: t("16:9 · Tự thêm ảnh và nội dung"),
  },
];

export function projectFromTemplate(
  id: TemplateId,
  voiceId: string
): Omit<VideoProject, "id"> {
  if (id === "lesson") {
    return {
      captions: false,
      name: t("Vòng tuần hoàn của nước"),
      portrait: false,
      scenes: LESSON.map((row) => fromRow(row, LESSON_TAG, voiceId)),
    };
  }
  if (id === "short") {
    return {
      captions: true,
      name: t("Ba mẹo chụp hoàng hôn"),
      portrait: true,
      scenes: SHORT.map((row, index) =>
        fromRow(
          row,
          index === 0 ? t("Góc nhiếp ảnh") : t("Mẹo {0}", index),
          voiceId
        )
      ),
    };
  }
  return {
    captions: false,
    name: t("Video chưa đặt tên"),
    portrait: false,
    scenes: [newScene(voiceId, { title: t("Tiêu đề mới") })],
  };
}

export const sceneName = (scene: VideoScene) =>
  scene.title.trim() || scene.label || t("Chưa đặt tên");
