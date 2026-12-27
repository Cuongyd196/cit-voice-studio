import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  FileText,
  ImagePlus,
  Loader2,
  Save,
  Sparkles,
} from "lucide-react";
import type React from "react";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { t, uiLanguage } from "@/i18n";
import { downloadBlobAsFile } from "../audio-engine";
import { readTextFile } from "../read-text-file";
import { SceneCanvas } from "./SceneCanvas";
import { buildPrompt, SAMPLES } from "./script-samples";
import { projectFromScript, sceneName } from "./templates";
import { buildTimeline, formatClock } from "./timeline";
import { VideoDialog } from "./VideoDialog";
import {
  MAX_SCENES,
  matchImages,
  type ParsedScript,
  parseScript,
  type ScriptWarning,
} from "./video-script";

/** Kịch bản đang soạn: lỡ đóng hộp thoại rồi mở lại vẫn còn. */
let draft = "";

/** Xem trước chừng này cảnh là đủ thấy; vẽ hàng trăm cảnh mỗi lần gõ thì khựng. */
const PREVIEW_SCENES = 40;
const SCENE_COUNTS = [0, 5, 7, 10, 15];
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export interface ScriptChoice {
  /** Ảnh của từng cảnh, theo thứ tự cảnh. */
  images: (File | null)[];
  script: ParsedScript;
}

function warningText({ field, kind, scene, value }: ScriptWarning): string {
  const text =
    kind === "ignored"
      ? t('Mục "{0}" chưa dùng được nên đã bỏ qua.', field)
      : t('Không có "{1}" cho mục "{0}", dùng mặc định.', field, value);
  return scene > 0 ? t("Cảnh {0}: {1}", scene, text) : text;
}

export const ScriptDialog: React.FC<{
  busy: boolean;
  /** Lỗi của lần tạo dự án vừa rồi. */
  error: string;
  onClose: () => void;
  onCreate: (choice: ScriptChoice) => void;
}> = ({ busy, error, onClose, onCreate }) => {
  const [text, setText] = useState(draft);
  const [files, setFiles] = useState<File[]>([]);
  const [urls, setUrls] = useState<Map<File, string>>(new Map());
  const [asking, setAsking] = useState(false);
  const [tried, setTried] = useState(false);
  const [fileError, setFileError] = useState("");
  const textInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const next = new Map(
      files.map((file): [File, string] => [file, URL.createObjectURL(file)])
    );
    setUrls(next);
    return () => {
      for (const url of next.values()) {
        URL.revokeObjectURL(url);
      }
    };
  }, [files]);

  const shownText = useDeferredValue(text);
  const script = useMemo(() => parseScript(shownText), [shownText]);
  const { images, unused } = useMemo(
    () => matchImages(script.scenes, files),
    [files, script]
  );
  // Ảnh chưa nằm trong dự án nào: điền tạm tên file để cảnh vẽ theo bố cục có ảnh.
  const scenes = useMemo(
    () =>
      projectFromScript(script, images.map(Boolean), "").scenes.map(
        (scene, index) => ({ ...scene, image: images[index]?.name })
      ),
    [images, script]
  );
  const matched = images.filter(Boolean).length;
  const tooMany = scenes.length > MAX_SCENES;
  const problem = fileError || (tried && error);

  const change = (next: string) => {
    draft = next;
    setText(next);
    setFileError("");
  };
  /** Thay cả kịch bản: hỏi trước nếu người dùng đã tự soạn. */
  const replace = (next: string) => {
    const own =
      text.trim() && !Object.values(SAMPLES[uiLanguage]).includes(text);
    if (
      !own ||
      // biome-ignore lint/suspicious/noAlert: thay là mất kịch bản đang soạn
      window.confirm(t("Thay kịch bản đang có trong ô?"))
    ) {
      change(next);
    }
  };
  const openText = async (file: File) => {
    if (file.size > MAX_FILE_BYTES) {
      setFileError(t("File quá lớn. Kịch bản là file chữ .txt, tối đa 2 MB."));
      return;
    }
    try {
      replace(await readTextFile(file));
    } catch {
      setFileError(t("Không đọc được file này."));
    }
  };
  // BOM và xuống dòng CRLF để Notepad cũ trên Windows mở đúng dấu tiếng Việt.
  const save = () =>
    downloadBlobAsFile(
      new Blob([`\uFEFF${text.replace(/\r?\n/g, "\r\n")}`], {
        type: "text/plain;charset=utf-8",
      }),
      `${script.name || t("Kịch bản video")}.txt`
    );

  // Mỗi màn một key: đổi màn thì hộp thoại nhận lại tiêu điểm, phím Esc vẫn dùng được.
  if (asking) {
    return (
      <VideoDialog
        key="prompt"
        onClose={onClose}
        title={t("Nhờ AI viết kịch bản")}
        wide={true}
      >
        <PromptView
          onBack={() => setAsking(false)}
          portrait={script.portrait}
        />
      </VideoDialog>
    );
  }

  return (
    <VideoDialog
      key="script"
      onClose={onClose}
      title={t("Nhập kịch bản")}
      wide={true}
    >
      <div className="video-script-tools">
        <button
          className="video-outline"
          onClick={() => textInputRef.current?.click()}
          type="button"
        >
          <FileText size={16} /> {t("Mở file .txt")}
        </button>
        <button
          className="video-outline"
          onClick={() => setAsking(true)}
          type="button"
        >
          <Sparkles size={16} /> {t("Nhờ AI viết")}
        </button>
        <span>{t("Xem mẫu:")}</span>
        <button
          className="video-outline"
          onClick={() => replace(SAMPLES[uiLanguage].lesson)}
          type="button"
        >
          {t("Bài giảng")}
        </button>
        <button
          className="video-outline"
          onClick={() => replace(SAMPLES[uiLanguage].short)}
          type="button"
        >
          {t("Video ngắn")}
        </button>
        <span className="video-push" />
        <button
          className="video-outline"
          disabled={!text.trim()}
          onClick={save}
          type="button"
        >
          <Save size={16} /> {t("Lưu thành .txt")}
        </button>
      </div>
      <input
        accept=".txt,.md,text/plain"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) {
            openText(file);
          }
        }}
        ref={textInputRef}
        type="file"
      />
      {problem && (
        <p className="video-error" role="alert">
          {problem}
        </p>
      )}

      <div className="video-script">
        <label className="video-field">
          {t("Kịch bản")}
          <textarea
            onChange={(event) => change(event.target.value)}
            placeholder={t(
              "Dán kịch bản vào đây, hoặc bấm Bài giảng ở trên để xem mẫu.\n\nCảnh 1\nTiêu đề: Chữ lớn trên hình\nMô tả: Dòng chữ nhỏ bên dưới\nLời đọc: Giọng đọc sẽ nói câu này.\n\nVăn bản thường cũng được: mỗi đoạn thành một cảnh."
            )}
            spellCheck={false}
            value={text}
          />
        </label>
        <section aria-label={t("Xem trước các cảnh")}>
          <p className="video-label" role="status">
            {scenes.length > 0
              ? t(
                  "{0} cảnh · khoảng {1} · khung {2}",
                  scenes.length,
                  formatClock(buildTimeline(scenes).total),
                  script.portrait ? "9:16" : "16:9"
                )
              : t("Xem trước các cảnh")}
          </p>
          {scenes.length === 0 && (
            <p className="video-note">
              {t("Các cảnh sẽ hiện ở đây khi có kịch bản.")}
            </p>
          )}
          {scenes.length > 0 && !script.structured && (
            <p className="video-note">
              {t(
                "Văn bản chưa ghi cảnh nên ứng dụng tự chia theo đoạn, câu đầu lên hình."
              )}
            </p>
          )}
          {script.warnings.length > 0 && (
            <ul className="video-script-warnings">
              {script.warnings.slice(0, 5).map((warning) => (
                <li key={`${warning.scene}-${warning.field}-${warning.value}`}>
                  <AlertCircle aria-hidden="true" size={14} />
                  {warningText(warning)}
                </li>
              ))}
              {script.warnings.length > 5 && (
                <li>{t("Và {0} dòng khác.", script.warnings.length - 5)}</li>
              )}
            </ul>
          )}
          <ol className="video-script-scenes">
            {scenes.slice(0, PREVIEW_SCENES).map((scene, index) => {
              const image = images[index];
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: cảnh chỉ khác nhau ở thứ tự
                <li key={index}>
                  <i>
                    <SceneCanvas
                      captions={script.captions}
                      imageUrl={(image && urls.get(image)) ?? null}
                      portrait={script.portrait}
                      scene={scene}
                      size="thumb"
                    />
                  </i>
                  <span>
                    <b>
                      {index + 1}. {sceneName(scene)}
                    </b>
                    <small>{scene.script || t("Không có lời đọc")}</small>
                    {scene.imageHint && (
                      <small>{t("Gợi ý ảnh: {0}", scene.imageHint)}</small>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
          {scenes.length > PREVIEW_SCENES && (
            <p className="video-note">
              {t("Và {0} cảnh nữa.", scenes.length - PREVIEW_SCENES)}
            </p>
          )}
        </section>
      </div>

      <div className="video-script-images">
        <button
          className="video-outline"
          onClick={() => imageInputRef.current?.click()}
          type="button"
        >
          <ImagePlus size={16} /> {t("Chọn ảnh cho các cảnh")}
        </button>
        <p className="video-note" role="status">
          {files.length === 0
            ? t(
                "Không bắt buộc. Đặt tên ảnh theo số cảnh: 1.png, 2.jpg… Thiếu thì thêm sau."
              )
            : t("Đã ghép {0} ảnh vào {1} cảnh.", matched, scenes.length)}
          {unused.length > 0 &&
            ` ${t(
              "Chưa biết đặt vào đâu: {0}.",
              unused.map((file) => file.name).join(", ")
            )}`}
        </p>
        <input
          accept="image/png,image/jpeg,image/webp"
          hidden
          multiple
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])];
            event.target.value = "";
            if (chosen.length > 0) {
              setFiles(chosen);
            }
          }}
          ref={imageInputRef}
          type="file"
        />
        <button
          className="studio-primary"
          disabled={
            busy || scenes.length === 0 || tooMany || shownText !== text
          }
          onClick={() => {
            setTried(true);
            onCreate({ images, script });
          }}
          type="button"
        >
          {busy && <Loader2 className="animate-spin" size={16} />}
          {t("Tạo {0} cảnh", scenes.length)}
        </button>
      </div>
      {tooMany && (
        <p className="video-error" role="alert">
          {t(
            "Một dự án có tối đa {0} cảnh. Hãy chia kịch bản thành nhiều phần.",
            MAX_SCENES
          )}
        </p>
      )}
    </VideoDialog>
  );
};

/** Dự án đã tạo xong thì bỏ bản nháp, lần sau mở ra ô trống. */
export const clearScriptDraft = () => {
  draft = "";
};

const PromptView: React.FC<{ onBack: () => void; portrait: boolean }> = ({
  onBack,
  portrait: initialPortrait,
}) => {
  const [topic, setTopic] = useState("");
  const [portrait, setPortrait] = useState(initialPortrait);
  const [scenes, setScenes] = useState(0);
  const [copied, setCopied] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  const prompt = buildPrompt(uiLanguage, { portrait, scenes, topic });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
    } catch {
      // Không được phép dùng bộ nhớ tạm: bôi đen sẵn để người dùng bấm Ctrl+C.
      promptRef.current?.select();
    }
  };

  return (
    <>
      <p className="video-note">
        {t(
          "Điền chủ đề, sao chép câu lệnh rồi dán vào ChatGPT, Gemini hoặc Claude. Chép câu trả lời, quay lại đây và dán vào ô kịch bản."
        )}
      </p>
      <div className="video-script">
        <div className="video-prompt-options">
          <label className="video-field">
            {t("Chủ đề hoặc nội dung có sẵn")}
            <textarea
              onChange={(event) => {
                setTopic(event.target.value);
                setCopied(false);
              }}
              placeholder={t("Ví dụ: Vì sao phải uống đủ nước mỗi ngày")}
              value={topic}
            />
          </label>
          <label className="video-field">
            {t("Khung hình")}
            <select
              onChange={(event) => {
                setPortrait(event.target.value === "portrait");
                setCopied(false);
              }}
              value={portrait ? "portrait" : "landscape"}
            >
              <option value="landscape">{t("Ngang 16:9")}</option>
              <option value="portrait">{t("Dọc 9:16")}</option>
            </select>
          </label>
          <label className="video-field">
            {t("Số cảnh")}
            <select
              onChange={(event) => {
                setScenes(Number(event.target.value));
                setCopied(false);
              }}
              value={scenes}
            >
              {SCENE_COUNTS.map((count) => (
                <option key={count} value={count}>
                  {count === 0 ? t("Để AI tự chọn") : t("{0} cảnh", count)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="video-field">
          {t("Câu lệnh cho AI")}
          <textarea readOnly ref={promptRef} value={prompt} />
        </label>
      </div>
      <div className="video-dialog-actions">
        <button className="video-outline" onClick={onBack} type="button">
          <ArrowLeft size={16} /> {t("Quay lại dán kịch bản")}
        </button>
        <button className="studio-primary" onClick={copy} type="button">
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? t("Đã sao chép") : t("Sao chép câu lệnh")}
        </button>
      </div>
    </>
  );
};
