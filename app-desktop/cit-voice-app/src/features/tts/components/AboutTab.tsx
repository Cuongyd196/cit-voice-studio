import {
  AlertTriangle,
  Captions,
  Clapperboard,
  Code2,
  Cpu,
  ExternalLink,
  Globe,
  Heart,
  Lock,
  Mic,
  Sparkles,
  Users,
  Volume2,
} from "lucide-react";
import type React from "react";
import { t, tServer } from "@/i18n";
import type { AppUpdateInfo } from "../api";
import { UpdateCheckButton } from "./AppUpdate";

// Kho ma nguon cua ban CIT Voice Studio (dung o ca the nguon goc lan chan trang).
const REPO_CIT = "https://github.com/Cuongyd196/cit-voice-studio";

/** Tính năng chính của cả ứng dụng, không gắn với một mô hình nào. */
const features = () => [
  {
    icon: Mic,
    title: t("Đọc văn bản"),
    text: t(
      "Nhiều giọng Bắc, Trung, Nam. Chỉnh tốc độ, chỗ nghỉ, cách phát âm và sửa lại từng câu."
    ),
  },
  {
    icon: Sparkles,
    title: t("Nhân bản giọng"),
    text: t(
      "Thu micro vài giây hoặc nhập file âm thanh để tạo giọng riêng. Chỉ dùng giọng bạn có quyền sử dụng."
    ),
  },
  {
    icon: Users,
    title: t("Podcast và hội thoại"),
    text: t("Mỗi nhân vật một giọng, tự ghép thành một file âm thanh."),
  },
  {
    icon: Captions,
    title: t("Phụ đề và lồng tiếng"),
    text: t(
      "Xuất phụ đề kèm giọng đọc, hoặc đọc file phụ đề có sẵn theo đúng mốc thời gian."
    ),
  },
  {
    icon: Clapperboard,
    title: t("Tạo Video"),
    text: t(
      "Ghép ảnh, chữ, giọng đọc và nhạc nền thành video MP4, ngang hoặc dọc."
    ),
  },
  {
    icon: Lock,
    title: t("Riêng tư trên máy bạn"),
    text: t(
      "Văn bản, giọng nói và video được xử lý ngay trên máy, không gửi ra ngoài. Không cần tài khoản."
    ),
  },
];

/** Mô hình của bên thứ ba: ai làm, dùng để làm gì, giấy phép, đường dẫn. */
const models = () => [
  {
    name: "VieNeu-TTS",
    author: t("Phạm Nguyễn Ngọc Bảo"),
    license: "Apache 2.0",
    text: t(
      "Giọng tiếng Việt và nhân bản giọng, có sẵn trong bộ cài. CIT Voice Studio được phát triển từ dự án này."
    ),
    github: "pnnbao97/VieNeu-TTS",
    huggingFace: "pnnbao-ump/VieNeu-TTS",
  },
  {
    name: "VieNeu-TTS d3",
    author: "Blaze AI",
    license: "Apache 2.0",
    text: t(
      "Bản cải tiến của VieNeu-TTS, tải thêm khi cần. Phân phối lại với sự cho phép của tác giả."
    ),
    huggingFace: "blaze-voice-ai/vienue-v3-turbo-enhanced",
  },
  {
    name: "ZeroTTS",
    author: "ZeroWeight AI",
    license: "MIT",
    text: t("Giọng tiếng Việt, tải thêm khi cần."),
    github: "zeroweight-ai/ZeroTTS",
    huggingFace: "zeroweight-ai/ZeroTTS",
  },
  {
    name: "Bambu Breeze",
    author: "Biubiu82",
    license: "Apache 2.0",
    text: t("Giọng tiếng Việt, tải thêm khi cần."),
    github: "Biubiu82/bambu-breeze",
    huggingFace: "Achilles822/bambu-breeze",
  },
  {
    name: "Supertonic 3",
    author: "Supertone Inc.",
    license: "OpenRAIL-M",
    text: t(
      "Đọc 31 ngôn ngữ, tải thêm khi cần. Giấy phép cấm mạo danh, lừa đảo và đăng nội dung AI mà không ghi rõ."
    ),
    github: "supertone-oss-archive/supertonic",
    huggingFace: "supertone-oss-archive/supertonic-3",
  },
  {
    name: "Kokoro-82M",
    author: "hexgrad",
    license: "Apache 2.0",
    text: t(
      "Giọng bản xứ của 8 ngôn ngữ, tải thêm khi cần. Bộ tách âm tải kèm có phần GPL-3.0, không nằm trong bộ cài."
    ),
    github: "hexgrad/kokoro",
    huggingFace: "hexgrad/Kokoro-82M",
  },
];

const LINK_CLASS =
  "inline-flex items-center gap-1 font-bold text-brand-600 hover:underline dark:text-brand-400";

interface AboutTabProps {
  apiUrl: string;
  engineName?: string;
  onUpdateChecked: (info: AppUpdateInfo) => void;
  sampleRate?: number;
  /** Phien ban dang chay + ban moi (tu /api/app/update); null khi chua hoi duoc. */
  update: AppUpdateInfo | null;
}

export const AboutTab: React.FC<AboutTabProps> = ({
  apiUrl,
  onUpdateChecked,
  update,
  engineName,
  sampleRate = 48_000,
}) => {
  return (
    <div className="fade-in-50 mx-auto w-full animate-in space-y-6 pb-10 duration-300">
      {/* 1. Hero Banner */}
      <div className="relative overflow-hidden rounded-[14px] border border-border bg-gradient-to-br from-card via-card/95 to-card p-6 shadow-md md:p-8">
        <div className="pointer-events-none absolute top-0 right-0 -mt-8 -mr-8 h-56 w-56 rounded-full bg-brand-500/10 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 left-1/3 -mb-12 h-64 w-64 rounded-full bg-cyan-500/10 blur-3xl" />

        <div className="relative flex flex-col items-start justify-between gap-6 md:flex-row md:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-brand-500 via-teal-500 to-cyan-500 text-white shadow-brand-500/25 shadow-md">
              <Volume2 className="h-7 w-7" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-black text-2xl text-foreground tracking-tight md:text-3xl">
                  CIT Voice Studio
                </h2>
                <span className="rounded-full border border-brand-500/30 bg-brand-500/15 px-2.5 py-0.5 font-bold text-brand-600 text-xs uppercase shadow-xs dark:text-brand-400">
                  Desktop Edition{update ? ` v${update.current}` : ""}
                </span>
              </div>
              <p className="mt-1.5 max-w-2xl text-muted-foreground text-sm leading-relaxed">
                {t(
                  "Ứng dụng tạo giọng nói và video bằng AI, chạy ngay trên máy tính của bạn. Đọc văn bản, nhân bản giọng, làm podcast, lồng tiếng theo phụ đề và ghép thành video. Đọc tiếng Việt và hơn 30 ngôn ngữ khác khi tải thêm mô hình."
                )}
              </p>
              <div className="mt-3">
                <UpdateCheckButton
                  apiUrl={apiUrl}
                  info={update}
                  onChecked={onUpdateChecked}
                />
              </div>
              <p className="mt-3 flex items-start gap-1.5 text-muted-foreground text-sm leading-relaxed">
                <Heart className="mt-1 h-4 w-4 shrink-0 text-rose-500" />
                <span>
                  {t("Ứng dụng miễn phí. Muốn ủng hộ tác giả, mời bạn xem")}{" "}
                  <a
                    className={LINK_CLASS}
                    href="https://cuongit.net/donate"
                    rel="noreferrer"
                    target="_blank"
                  >
                    <span>cuongit.net/donate</span>
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                </span>
              </p>
            </div>
          </div>

          {/* Mô hình đang chạy, đổi theo lựa chọn trong Cài đặt. */}
          {engineName && (
            <div className="flex w-full shrink-0 items-center gap-2 rounded-xl border border-border/60 bg-secondary/60 px-3.5 py-2 text-xs md:w-auto">
              <Cpu className="h-4 w-4 shrink-0 text-brand-500" />
              <div>
                <div className="font-semibold text-[12px] text-muted-foreground">
                  {t("Mô hình đang dùng")}
                </div>
                <div className="font-bold text-foreground">
                  {tServer(engineName)}
                </div>
                <div className="text-[12px] text-muted-foreground">
                  {t("Âm thanh")} {sampleRate / 1000} kHz
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Tính năng chính */}
      <div className="studio-feature-grid">
        {features().map(({ icon: Icon, title, text }) => (
          <div
            className="flex items-start gap-3 rounded-xl border border-border/70 bg-card p-4 shadow-xs"
            key={title}
          >
            <div className="shrink-0 rounded-lg bg-brand-500/10 p-2.5 text-brand-500">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h4 className="font-bold text-foreground text-sm">{title}</h4>
              <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
                {text}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* 3. Canh bao su dung: nhan ban giong va gia mao giong la rui ro lon nhat
          cua mot app TTS offline, nen dat truoc phan nguon goc. */}
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-5 shadow-xs">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
          <h3 className="font-bold text-amber-700 text-sm uppercase tracking-wide dark:text-amber-300">
            {t("Cảnh báo")}
          </h3>
        </div>
        <ul className="mt-3 list-disc space-y-1.5 pl-5 text-foreground/90 text-sm leading-relaxed">
          <li>
            <strong>{t("Cần có quyền sử dụng giọng:")}</strong>{" "}
            {t(
              "chỉ nhân bản giọng của bạn hoặc giọng được chủ giọng cho phép. Cam kết trong ứng dụng không phải xác minh danh tính hay chứng nhận quyền sở hữu."
            )}
          </li>
          <li>
            <strong>{t("Không giả mạo giọng người khác")}</strong>{" "}
            {t(
              "(người thân, người nổi tiếng, cán bộ, cơ quan, doanh nghiệp…) để lừa đảo, vay mượn tiền, bôi nhọ, xúc phạm hay gây hiểu lầm."
            )}
          </li>
          <li>
            <strong>{t("Tôn trọng bản quyền:")}</strong>{" "}
            {t(
              "văn bản (sách, truyện, báo) phải là của bạn hoặc đã được phép sử dụng."
            )}
          </li>
          <li>
            {t("Khi đăng tải công khai nội dung mô phỏng giọng người thật,")}{" "}
            <strong>{t("phải ghi rõ “giọng đọc được tạo bằng AI”")}</strong>.
          </li>
        </ul>
        <p className="mt-3 border-amber-500/30 border-t pt-2 text-muted-foreground text-xs leading-relaxed">
          {t(
            "Người dùng tự chịu trách nhiệm trước pháp luật về nội dung mình tạo ra. Tác giả CIT Voice Studio và tác giả các mô hình giọng nói không chịu trách nhiệm với việc sử dụng sai mục đích."
          )}
        </p>
      </div>

      {/* 4. Bản quyền: ứng dụng trước, rồi từng mô hình của ai và giấy phép gì. */}
      <div className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs">
        <div>
          <h3 className="font-bold text-foreground text-sm">
            {t("Bản quyền")}
          </h3>
          <p className="mt-1.5 text-foreground/90 text-sm leading-relaxed">
            {t(
              "CIT Voice Studio do Cường IT phát triển, mã nguồn mở theo giấy phép Apache 2.0."
            )}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <a
              className={LINK_CLASS}
              href={REPO_CIT}
              rel="noreferrer"
              target="_blank"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>Cuongyd196/cit-voice-studio</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
            <a
              className={LINK_CLASS}
              href="https://me.cuongit.net"
              rel="noreferrer"
              target="_blank"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>me.cuongit.net</span>
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        </div>

        <div className="border-border/50 border-t pt-4">
          <h3 className="font-bold text-foreground text-sm">
            {t("Các mô hình giọng nói")}
          </h3>
          <p className="mt-1.5 text-muted-foreground text-xs leading-relaxed">
            {t(
              "Mỗi mô hình thuộc bản quyền của tác giả đó. CIT Voice Studio là ứng dụng độc lập, không phải sản phẩm chính thức của họ."
            )}
          </p>
          <ul className="mt-2 divide-y divide-border/50">
            {models().map((model) => (
              <li className="py-2.5 text-xs" key={model.name}>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <strong className="text-foreground text-sm">
                    {model.name}
                  </strong>
                  <span className="text-muted-foreground">
                    {model.author} · {model.license}
                  </span>
                </div>
                <p className="mt-0.5 text-foreground/90 leading-relaxed">
                  {model.text}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                  {model.github && (
                    <a
                      className={LINK_CLASS}
                      href={`https://github.com/${model.github}`}
                      rel="noreferrer"
                      target="_blank"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      <span>{model.github}</span>
                      <ExternalLink className="h-3 w-3 opacity-70" />
                    </a>
                  )}
                  <a
                    className={LINK_CLASS}
                    href={`https://huggingface.co/${model.huggingFace}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <span>Hugging Face</span>
                    <ExternalLink className="h-3 w-3 opacity-70" />
                  </a>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 5. Footer */}
      <div className="pt-1 text-center">
        <a
          className="inline-flex items-center gap-1.5 font-bold text-muted-foreground text-xs transition-colors hover:text-sky-500"
          href={REPO_CIT}
          rel="noreferrer"
          target="_blank"
        >
          <span>{t("Cường IT")}</span>
          <ExternalLink className="h-3 w-3 opacity-70" />
        </a>
      </div>
    </div>
  );
};
