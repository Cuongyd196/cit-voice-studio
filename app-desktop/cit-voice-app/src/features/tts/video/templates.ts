import { t, uiLanguage } from "@/i18n";
import { DEFAULT_TRANSITION, type TransitionId } from "./effects";
import { DEFAULT_BACKGROUND } from "./layouts";
import { DEFAULT_HOLD } from "./timeline";
import type { VideoProject, VideoScene } from "./types";
import { type ParsedScript, sceneContents } from "./video-script";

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
    background: DEFAULT_BACKGROUND,
    desc: "",
    hold: DEFAULT_HOLD,
    id: newSceneId(),
    layout: "center",
    script: "",
    speed: 1,
    tag: "",
    title: "",
    transition: DEFAULT_TRANSITION,
    voiceId,
    ...content,
  };
}

// Ảnh của các mẫu, mỗi thứ tiếng một bộ; nguồn ở docs/tao-video/anh-mau.html.
const PICTURES = import.meta.glob<string>("./template-images/*.webp", {
  eager: true,
  import: "default",
  query: "?url",
});
const pictureUrl = (name: string) =>
  PICTURES[`./template-images/${name}-${uiLanguage}.webp`];

type Row = Pick<
  VideoScene,
  "background" | "desc" | "layout" | "script" | "tag" | "title"
> & { picture: string | null };

const LESSON_TAG = t("Tin học • Bài 1");
const LESSON: Row[] = [
  {
    background: "#16212e",
    desc: t("Bài đầu tiên để tự làm một trang web"),
    layout: "cover",
    picture: "html-1",
    script: t(
      "Chào các em! Mỗi trang web các em xem hằng ngày đều bắt đầu từ HTML. Hôm nay chúng ta cùng tìm hiểu HTML là gì nhé."
    ),
    tag: LESSON_TAG,
    title: t("HTML là gì?"),
  },
  {
    background: "#dbeafe",
    desc: t("Mỗi phần trên trang là một phần tử HTML"),
    layout: "after",
    picture: "html-2",
    script: t(
      "HTML là ngôn ngữ đánh dấu, dùng để mô tả nội dung của trang web: đâu là tiêu đề, đâu là đoạn văn, đâu là hình ảnh. Trình duyệt đọc HTML rồi hiện thành trang mà các em thấy."
    ),
    tag: t("Khái niệm"),
    title: t("Bộ khung của trang web"),
  },
  {
    background: "#fff0b8",
    desc: t("Thẻ mở, nội dung, thẻ đóng"),
    layout: "before",
    picture: "html-3",
    script: t(
      "HTML được viết bằng các thẻ. Phần lớn các thẻ đi theo cặp: thẻ mở ở đầu, thẻ đóng ở cuối, còn nội dung nằm ở giữa. Thẻ đóng có thêm một dấu gạch chéo."
    ),
    tag: t("Cú pháp"),
    title: t("Thẻ HTML"),
  },
  {
    background: "#f6eddc",
    desc: t("Phần đầu cho trình duyệt, phần thân cho người xem"),
    layout: "split",
    picture: "html-4",
    script: t(
      "Một trang HTML có hai phần chính. Phần đầu chứa thông tin cho trình duyệt, ví dụ tên trang. Phần thân chứa mọi thứ mà người xem nhìn thấy."
    ),
    tag: t("Cấu trúc"),
    title: t("Phần đầu và phần thân"),
  },
  {
    background: "#dff1ea",
    desc: t("Nhớ sáu thẻ này là làm được trang đầu tiên"),
    layout: "after",
    picture: "html-5",
    script: t(
      "Các em chỉ cần nhớ vài thẻ hay dùng: tiêu đề, đoạn văn, hình ảnh, liên kết, danh sách và nút bấm. Từng ấy là đủ để làm trang web đầu tiên."
    ),
    tag: t("Ghi nhớ"),
    title: t("Sáu thẻ hay dùng"),
  },
  {
    background: "#1e3a5f",
    desc: t("Viết mã, lưu lại, mở bằng trình duyệt"),
    layout: "photo",
    picture: "html-6",
    script: t(
      "Bây giờ các em hãy mở một trình soạn thảo, gõ vài dòng HTML, lưu lại rồi mở bằng trình duyệt. Trang web của các em sẽ hiện ra ngay."
    ),
    tag: t("Thực hành"),
    title: t("Từ mã đến trang web"),
  },
  {
    background: "#0f766e",
    desc: t("Làm một trang giới thiệu bản thân có tiêu đề, đoạn văn và ảnh"),
    layout: "card",
    picture: null,
    script: t(
      "Bài tập hôm nay: các em hãy làm một trang giới thiệu bản thân, có tiêu đề, một đoạn văn và một tấm ảnh. Hẹn gặp lại các em ở bài sau!"
    ),
    tag: t("Bài tập"),
    title: t("Đến lượt em!"),
  },
];

const SHORT: Row[] = [
  {
    background: "#0f766e",
    desc: t("Biến văn bản thành giọng nói"),
    layout: "cover",
    picture: "cit-1",
    script: t(
      "Bạn cần giọng đọc cho video hay bài giảng? Hãy thử CIT Voice Studio."
    ),
    tag: t("Giới thiệu"),
    title: "CIT Voice Studio",
  },
  {
    background: "#dff1ea",
    desc: t("Thêm tiếng cười, khoảng nghỉ ngay trong câu"),
    layout: "before",
    picture: "cit-2",
    script: t("Bạn chỉ cần gõ văn bản, bấm một nút là có giọng đọc tự nhiên."),
    tag: t("Đọc văn bản"),
    title: t("Gõ chữ, ra giọng"),
  },
  {
    background: "#0f766e",
    desc: t("Nam, nữ, đủ ba miền Bắc, Trung, Nam"),
    layout: "after",
    picture: "cit-3",
    script: t(
      "Có sẵn hai mươi lăm giọng tiếng Việt, nam và nữ, đủ ba miền Bắc, Trung, Nam."
    ),
    tag: t("Thư viện giọng"),
    title: t("25 giọng tiếng Việt"),
  },
  {
    background: "#fff0b8",
    desc: t("Chỉ cần 3 đến 8 giây ghi âm"),
    layout: "before",
    picture: "cit-4",
    script: t(
      "Muốn dùng giọng của chính mình? Ghi âm vài giây là nhân bản được."
    ),
    tag: t("Nhân bản giọng"),
    title: t("Giọng của riêng bạn"),
  },
  {
    background: "#1e3a5f",
    desc: t("Mỗi nhân vật một giọng"),
    layout: "photo",
    picture: "cit-5",
    script: t(
      "Viết kịch bản nhiều nhân vật, ứng dụng ghép thành một cuộc trò chuyện hoàn chỉnh."
    ),
    tag: t("Hội thoại"),
    title: t("Làm podcast dễ dàng"),
  },
  {
    background: "#ffffff",
    desc: t("Văn bản và giọng nói không rời khỏi máy bạn"),
    layout: "split",
    picture: "cit-6",
    script: t(
      "Ứng dụng miễn phí, chạy ngay trên máy tính, không cần tài khoản. Tải về và thử ngay hôm nay!"
    ),
    tag: t("Miễn phí"),
    title: t("Tải về dùng ngay"),
  },
];

const ROWS: Record<TemplateId, Row[]> = {
  blank: [],
  lesson: LESSON,
  short: SHORT,
};

const TEMPLATE_TRANSITION: Record<TemplateId, TransitionId> = {
  blank: DEFAULT_TRANSITION,
  lesson: DEFAULT_TRANSITION,
  short: "push",
};

const fromRow = ({ picture: _, ...content }: Row, voiceId: string) =>
  newScene(voiceId, {
    ...content,
    // Ảnh đặt cạnh chữ là hình có nội dung sát mép: phóng lên sẽ bị cắt.
    motion: ["cover", "photo"].includes(content.layout) ? "in" : "none",
  });

export interface Template {
  cover: VideoScene;
  id: TemplateId;
  name: string;
  note: string;
  /** Ảnh của cảnh bìa. */
  picture: string | null;
  portrait: boolean;
}

/** Cảnh bìa để xem trước: ảnh lấy thẳng từ ứng dụng, chưa nằm trong dự án nào. */
const coverOf = (row: Row) => ({
  cover: { ...fromRow(row, ""), image: row.picture ?? undefined },
  picture: row.picture && pictureUrl(row.picture),
});

export const TEMPLATES: Template[] = [
  {
    ...coverOf(LESSON[0]),
    id: "lesson",
    name: t("Bài giảng: HTML là gì?"),
    note: t("16:9 · 7 cảnh có ảnh và lời giảng"),
    portrait: false,
  },
  {
    ...coverOf(SHORT[0]),
    id: "short",
    name: t("Video ngắn: CIT Voice Studio"),
    note: t("9:16 · 6 cảnh có ảnh, lời đọc và phụ đề"),
    portrait: true,
  },
  {
    cover: newScene("", { title: t("Tiêu đề mới") }),
    id: "blank",
    name: t("Dự án trống"),
    note: t("16:9 · Tự thêm ảnh và nội dung"),
    picture: null,
    portrait: false,
  },
];

export function projectFromTemplate(
  id: TemplateId,
  voiceId: string
): Omit<VideoProject, "id"> {
  if (id === "blank") {
    return {
      captions: false,
      name: t("Video chưa đặt tên"),
      portrait: false,
      scenes: [newScene(voiceId, { title: t("Tiêu đề mới") })],
    };
  }
  return {
    captions: id === "short",
    name: id === "lesson" ? t("HTML là gì?") : t("Giới thiệu CIT Voice Studio"),
    portrait: id === "short",
    scenes: ROWS[id].map((row) => ({
      ...fromRow(row, voiceId),
      transition: TEMPLATE_TRANSITION[id],
    })),
  };
}

/** Dự án từ kịch bản. ``hasImage``: cảnh nào sẽ có ảnh, để chọn bố cục cho hợp. */
export function projectFromScript(
  script: ParsedScript,
  hasImage: boolean[],
  voiceId: string
): Omit<VideoProject, "id"> {
  return {
    captions: script.captions,
    name: script.name.slice(0, 100) || t("Video từ kịch bản"),
    portrait: script.portrait,
    scenes: sceneContents(script.scenes, hasImage).map((content) =>
      newScene(voiceId, content)
    ),
  };
}

/** Ảnh mẫu theo thứ tự cảnh, để chép vào dự án mới; null là cảnh chỉ có chữ. */
export function templatePictures(id: TemplateId): Promise<(File | null)[]> {
  return Promise.all(
    ROWS[id].map(async ({ picture }) => {
      if (!picture) {
        return null;
      }
      const response = await fetch(pictureUrl(picture));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return new File([await response.blob()], `${picture}.webp`);
    })
  );
}

export const sceneName = (scene: VideoScene) =>
  scene.title.trim() || scene.label || t("Chưa đặt tên");
