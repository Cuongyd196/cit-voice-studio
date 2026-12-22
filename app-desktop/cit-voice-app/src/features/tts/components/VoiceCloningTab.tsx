import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileUp,
  Mic,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import {
  addCustomVoice,
  type ConsentInfo,
  fetchConsentInfo,
  generateToHistory,
} from "../api";
import {
  type DecodedReference,
  decodeReferenceAudio,
  ReferenceTooLongError,
} from "../audio-engine";
import { downloadHistoryAudio, fromServer } from "../history";
import { useModelCaps } from "../model-caps";
import {
  bestSelection,
  encodeWav,
  REF_EDIT_MAX_SECONDS,
  REF_MIN_SECONDS,
  type RefSelection,
} from "../ref-audio";
import type { HistoryEntry } from "../types";
import { useCaretInsert } from "../use-caret-insert";
import { EmotionBar } from "./EmotionBar";
import { type MicIssue, MicIssueNotice, micIssueFrom } from "./MicIssueNotice";
import { ReferenceTrimmer } from "./ReferenceTrimmer";

const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && err.message ? err.message : fallback;

interface VoiceCloningTabProps {
  apiUrl: string;
  isActive: boolean;
  onAddCustomVoice: (voiceId: string) => Promise<void>;
  onAddHistory: (entry: HistoryEntry) => void;
  onDeleteCustomVoice: (voiceId: string) => Promise<void>;
}

// Micro và file âm thanh dùng chung cam kết quyền sử dụng, không cần ASR.
// Cả hai lưu giọng và cam kết trên máy, không xác minh danh tính người dùng.

// File được giải mã ngay trong trình duyệt rồi gửi WAV ngắn lên máy chủ, nên
// nhận được mọi định dạng WebView2 giải mã được; chỉ mở các đuôi người dùng hay có.
const SOURCE_EXTENSIONS = [".mp3", ".wav", ".m4a"];
const SOURCE_ACCEPT = `${SOURCE_EXTENSIONS.join(",")},audio/mpeg,audio/wav,audio/mp4`;
const SOURCE_FORMATS = t("MP3, WAV hoặc M4A");
const MIC_STORAGE_KEY = "cit-clone-mic";

/** Danh sách micro; tên micro chỉ có sau khi người dùng cho phép dùng micro. */
async function listMicrophones(): Promise<MediaDeviceInfo[]> {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(
    (d) =>
      d.kind === "audioinput" &&
      d.deviceId !== "" &&
      d.deviceId !== "default" &&
      d.deviceId !== "communications"
  );
}

/** Cảnh báo chất lượng đoạn mẫu do máy chủ trả về (apps/ref_prep.py). */
function refWarningText(code: string): string {
  switch (code) {
    case "too_short":
      return t(
        "Đoạn mẫu có ít hơn 3 giây tiếng nói nên giọng có thể không giống. Nên đọc liền 3–8 giây."
      );
    case "noisy":
      return t(
        "Đoạn mẫu có nhiều tiếng ồn nền. Thu lại ở nơi yên tĩnh để giọng giống hơn."
      );
    case "clipping":
      return t(
        "Đoạn mẫu bị vỡ tiếng do thu quá to. Để micro xa hơn hoặc giảm mức thu rồi thu lại."
      );
    case "quiet":
      return t(
        "Đoạn mẫu thu rất nhỏ. App đã tăng âm lượng, nhưng thu to hơn sẽ rõ giọng hơn."
      );
    case "no_speech":
      return t(
        "Không nhận ra tiếng nói trong đoạn mẫu. Hãy kiểm tra micro rồi thu lại."
      );
    default:
      return code;
  }
}

export const VoiceCloningTab: React.FC<VoiceCloningTabProps> = ({
  apiUrl,
  isActive,
  onAddCustomVoice,
  onDeleteCustomVoice,
  onAddHistory,
}) => {
  const { supportsCloning } = useModelCaps();
  // Bước 1: xác nhận quyền sử dụng.
  const [agreed, setAgreed] = useState(false);
  const [inputSource, setInputSource] = useState<"recording" | "file">(
    "recording"
  );
  const [isPreparing, setIsPreparing] = useState(false);
  const [sourceFileName, setSourceFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [consent, setConsent] = useState<ConsentInfo | null>(null);
  const [consentError, setConsentError] = useState<string | null>(null);

  // Bước 2: thu âm / chọn file, rồi chọn đoạn mẫu trên dạng sóng
  const [reference, setReference] = useState<DecodedReference | null>(null);
  const [selection, setSelection] = useState<RefSelection | null>(null);
  const [audioFile, setAudioFile] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Micro thu âm: "" là micro mặc định của hệ điều hành.
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [micId, setMicId] = useState(() => {
    try {
      return localStorage.getItem(MIC_STORAGE_KEY) ?? "";
    } catch {
      return "";
    }
  });

  // Bước 3: kiểm tra & lưu
  const [voiceName, setVoiceName] = useState(t("Giọng của tôi"));
  const [denoise, setDenoise] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedVoice, setSavedVoice] = useState<string | null>(null);
  const [refWarnings, setRefWarnings] = useState<string[]>([]);
  const [isDiscarding, setIsDiscarding] = useState(false);

  // Nghe thử giọng vừa tạo
  const [targetText, setTargetText] = useState(
    t("Xin chào các bạn! Đây là giọng đọc nhân bản bằng trí tuệ nhân tạo.")
  );
  const [speed, setSpeed] = useState(1.0);
  const [isGenerating, setIsGenerating] = useState(false);
  const caret = useCaretInsert(targetText, setTargetText, isGenerating);
  const [outputEntryId, setOutputEntryId] = useState<string | null>(null);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const refreshConsent = useCallback(async () => {
    try {
      setConsent(await fetchConsentInfo(apiUrl));
      setConsentError(null);
    } catch (err) {
      setConsentError(
        errorText(
          err,
          t(
            "Không tải được cam kết. Hãy kiểm tra kết nối với ứng dụng rồi mở lại tab."
          )
        )
      );
    }
  }, [apiUrl]);

  useEffect(() => {
    if (isActive) {
      refreshConsent();
    }
  }, [isActive, refreshConsent]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
  }, []);

  const [micIssue, setMicIssue] = useState<MicIssue | null>(null);
  const refreshMicrophones = useCallback(async () => {
    try {
      setMicDevices(await listMicrophones());
    } catch {
      setMicDevices([]);
    }
  }, []);

  useEffect(() => {
    if (!isActive) {
      return;
    }
    refreshMicrophones();
    const media = navigator.mediaDevices;
    // Vừa cắm hay rút micro: lỗi cũ không còn đúng nữa.
    const onDeviceChange = () => {
      setMicIssue(null);
      refreshMicrophones();
    };
    media?.addEventListener?.("devicechange", onDeviceChange);
    return () => media?.removeEventListener?.("devicechange", onDeviceChange);
  }, [isActive, refreshMicrophones]);

  // Chưa cấp quyền micro thì chưa có danh sách: bấm vào ô chọn sẽ xin quyền
  // (mở micro một thoáng rồi tắt ngay) để đọc tên các micro.
  const [isListingMics, setIsListingMics] = useState(false);
  // Bấm chuột vào ô chọn gây cả pointerdown lẫn focus: ref chặn việc hỏi quyền hai lần.
  const listingRef = useRef(false);
  const unlockMicrophones = async () => {
    if (micDevices.length > 0 || listingRef.current) {
      return;
    }
    listingRef.current = true;
    setIsListingMics(true);
    setMicIssue(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) {
        track.stop();
      }
      await refreshMicrophones();
    } catch (err) {
      setMicIssue(micIssueFrom(err));
    } finally {
      listingRef.current = false;
      setIsListingMics(false);
    }
  };

  const chooseMic = (id: string) => {
    setMicId(id);
    try {
      localStorage.setItem(MIC_STORAGE_KEY, id);
    } catch {
      // Không lưu được lựa chọn thì vẫn dùng cho lần thu này.
    }
  };

  // Micro đã chọn bị rút ra thì quay về micro mặc định.
  const activeMicId = micDevices.some((d) => d.deviceId === micId) ? micId : "";

  // Dừng micro khi rời tab (giữ bản nháp).
  useEffect(() => {
    if (!isActive) {
      stopRecording();
    }
  }, [isActive, stopRecording]);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) {
        URL.revokeObjectURL(audioPreviewUrl);
      }
    };
  }, [audioPreviewUrl]);

  const clearReference = () => {
    setReference(null);
    setSelection(null);
    setAudioFile(null);
    setAudioPreviewUrl(null);
    setAudioDuration(null);
  };

  const handleRecorded = async (raw: Blob) => {
    setIsPreparing(true);
    setErrorMessage(null);
    try {
      const decoded = await decodeReferenceAudio(raw, REF_EDIT_MAX_SECONDS);
      if (decoded.samples.length < REF_MIN_SECONDS * decoded.sampleRate) {
        clearReference();
        setErrorMessage(
          t(
            "Đoạn mẫu quá ngắn. Cần ít nhất {0} giây giọng nói rõ.",
            REF_MIN_SECONDS
          )
        );
        return;
      }
      setReference(decoded);
      setSelection(bestSelection(decoded.samples, decoded.sampleRate));
      setSavedVoice(null);
      setRefWarnings([]);
      setOutputUrl(null);
      setOutputEntryId(null);
      setSaveError(null);
    } catch (err) {
      clearReference();
      setErrorMessage(
        err instanceof ReferenceTooLongError
          ? t(
              "File quá dài để mở. Hãy cắt bớt file (dưới khoảng 10 phút) rồi thử lại."
            )
          : t(
              "Không đọc được âm thanh. Hãy chọn file {0} hợp lệ hoặc thu âm lại.",
              SOURCE_FORMATS
            )
      );
    } finally {
      setIsPreparing(false);
    }
  };

  // Đoạn chọn đổi thì đóng gói lại WAV gửi lên máy chủ và nghe thử. Chờ người dùng
  // kéo xong một chút: đóng gói 15 giây 48 kHz mỗi lần nhích thanh trượt là thừa.
  useEffect(() => {
    if (!(reference && selection)) {
      return;
    }
    const timer = setTimeout(() => {
      const sr = reference.sampleRate;
      const wav = encodeWav(
        reference.samples,
        sr,
        selection.start * sr,
        (selection.start + selection.length) * sr
      );
      setAudioFile(wav);
      setAudioPreviewUrl(URL.createObjectURL(wav));
      setAudioDuration(selection.length);
    }, 150);
    return () => clearTimeout(timer);
  }, [reference, selection]);

  const changeSource = (source: "recording" | "file") => {
    if (source === inputSource) {
      return;
    }
    setInputSource(source);
    clearReference();
    setSourceFileName("");
    setSavedVoice(null);
    setSaveError(null);
    setErrorMessage(null);
    setOutputUrl(null);
    setOutputEntryId(null);
  };

  const handleFileSelected = async (file?: File) => {
    if (!file) {
      return;
    }
    setSavedVoice(null);
    clearReference();
    setSaveError(null);
    setSourceFileName(file.name);
    const lowerName = file.name.toLowerCase();
    if (!SOURCE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
      setErrorMessage(
        t(
          "Hãy chọn file {0}. Mẫu nên có một người nói rõ, không nhạc nền.",
          SOURCE_FORMATS
        )
      );
      return;
    }
    await handleRecorded(file);
  };

  const startRecording = async () => {
    setMicIssue(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // Danh sách chưa tải (chưa cấp quyền) thì vẫn ưu tiên micro đã lưu;
        // "ideal" không báo lỗi nếu micro đó đã bị rút ra.
        audio: activeMicId
          ? { deviceId: { exact: activeMicId } }
          : micId && micDevices.length === 0
            ? { deviceId: { ideal: micId } }
            : true,
      });
      // Tên micro chỉ đọc được sau khi được cấp quyền: cập nhật danh sách.
      refreshMicrophones();
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };
      recorder.onstop = async () => {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        await handleRecorded(
          new Blob(audioChunksRef.current, {
            type: recorder.mimeType || "audio/webm",
          })
        );
      };
      mediaRecorderRef.current = recorder;
      recorder.start(100);
      setIsRecording(true);
      setRecordSeconds(0);
      setErrorMessage(null);
      recordTimerRef.current = setInterval(
        () => setRecordSeconds((s) => s + 1),
        1000
      );
    } catch (err) {
      setMicIssue(micIssueFrom(err));
    }
  };

  const handleSave = async () => {
    const name = voiceName.trim();
    if (!(name && audioFile && agreed && consent?.terms_version)) {
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      const saved = await addCustomVoice(apiUrl, {
        name,
        audioFile,
        denoise,
        inputSource,
        rightsConfirmed: agreed,
        rightsVersion: consent.terms_version,
      });
      await onAddCustomVoice(saved.voice_id);
      setSavedVoice(saved.voice_id);
      setRefWarnings(saved.reference?.warnings ?? []);
    } catch (err) {
      setSaveError(errorText(err, t("Không lưu được giọng.")));
    } finally {
      setIsSaving(false);
    }
  };

  // Nghe thử xong mà không ưng: xoá giọng (kèm cam kết) ngay tại đây rồi chỉnh lại
  // đoạn mẫu, thay vì phải sang danh sách giọng để xoá (issue #2). Giọng chỉ tạo
  // được qua bước lưu có cam kết - API không nhận file mẫu để nhân bản tạm.
  const handleDiscard = async () => {
    if (!savedVoice) {
      return;
    }
    setIsDiscarding(true);
    setSaveError(null);
    try {
      await onDeleteCustomVoice(savedVoice);
      setSavedVoice(null);
      setOutputUrl(null);
      setOutputEntryId(null);
    } catch (err) {
      setSaveError(errorText(err, t("Không bỏ được giọng vừa tạo.")));
    } finally {
      setIsDiscarding(false);
    }
  };

  const handleGenerate = async () => {
    if (!(savedVoice && targetText.trim())) {
      return;
    }
    setIsGenerating(true);
    setErrorMessage(null);
    try {
      const res = await generateToHistory(apiUrl, {
        text: targetText.trim(),
        voiceId: savedVoice,
        voiceName: savedVoice,
        speed,
      });
      const entry = fromServer(apiUrl, res.entry);
      setOutputEntryId(res.entry.id);
      setOutputUrl(entry.audioBlobUrl);
      onAddHistory(entry);
    } catch (err) {
      setErrorMessage(errorText(err, t("Lỗi khi đọc thử giọng.")));
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = async (fmt: "wav" | "mp3") => {
    if (!outputEntryId) {
      return;
    }
    try {
      await downloadHistoryAudio(
        apiUrl,
        outputEntryId,
        `cit_${savedVoice || "voice"}_${Date.now()}.${fmt}`,
        fmt
      );
    } catch (err) {
      setErrorMessage(errorText(err, t("Lỗi tải file.")));
    }
  };

  const canRecord = agreed && !isSaving && !isPreparing;
  const stepBadge = (n: number) => (
    <span className="flex h-6 w-6 items-center justify-center rounded-full border border-brand-500/20 bg-brand-500/10 font-bold text-brand-600 text-xs dark:text-brand-400">
      {n}
    </span>
  );

  let saveLabel = t("Tạo giọng & nghe thử");
  if (isSaving) {
    saveLabel = t("Đang tạo giọng…");
  } else if (savedVoice) {
    saveLabel = t("Đã tạo và lưu giọng");
  }

  // Mô hình giọng nước ngoài (Supertonic) chỉ có giọng sẵn; máy chủ cũng trả 400.
  if (!supportsCloning) {
    return (
      <div className="studio-tab-card mx-auto max-w-xl space-y-2 rounded-[14px] border border-border bg-card p-6 text-center shadow-sm">
        <Sparkles className="mx-auto h-6 w-6 text-brand-500" />
        <h3 className="font-bold text-foreground text-sm">
          {t("Mô hình đang dùng không nhân bản giọng")}
        </h3>
        <p className="text-muted-foreground text-xs leading-relaxed">
          {t(
            "Mô hình giọng nước ngoài chỉ có các giọng đọc sẵn. Muốn nhân bản giọng của bạn, mở"
          )}{" "}
          <strong>{t("Cài đặt → Mô hình")}</strong> {t("và chuyển về")}{" "}
          <strong>VieNeu-TTS v3 Turbo</strong>.
        </p>
      </div>
    );
  }

  return (
    <div
      className="studio-tab-grid studio-clone-layout fade-in-50 animate-in duration-300"
      data-agreed={agreed}
    >
      <div className="studio-span-5 clone-create">
        {/* Bước 1: xác nhận chủ giọng */}
        <div className="studio-tab-card clone-consent space-y-2.5 rounded-[14px] border border-border bg-card p-4 shadow-sm">
          <div className="studio-section-heading flex items-center gap-2 border-border/60 border-b pb-2.5">
            {stepBadge(1)}
            <h3 className="font-bold text-foreground text-sm">
              {t("Chọn nguồn giọng")}
            </h3>
          </div>
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-brand-500/20 bg-brand-500/5 px-3 py-2 text-brand-800 text-xs leading-relaxed dark:text-brand-200">
            <input
              checked={agreed}
              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
              disabled={isSaving || isPreparing || !consent?.rights_statement}
              onChange={(event) => {
                setAgreed(event.target.checked);
                if (!event.target.checked) {
                  stopRecording();
                }
              }}
              type="checkbox"
            />
            <span>{consent?.rights_statement}</span>
          </label>
          {consentError && (
            <p className="text-rose-600 text-xs" role="alert">
              {consentError}
            </p>
          )}
          <div className="clone-sources flex gap-2" inert={!agreed}>
            <button
              aria-pressed={inputSource === "recording"}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-3 py-2 font-semibold text-xs ${inputSource === "recording" ? "border-brand-500 bg-brand-500/10 text-brand-700 dark:text-brand-300" : "border-border bg-card text-foreground"}`}
              disabled={isRecording || isSaving || isPreparing}
              onClick={() => changeSource("recording")}
              type="button"
            >
              <Mic aria-hidden="true" size={16} /> {t("Thu micro")}
            </button>
            <button
              aria-pressed={inputSource === "file"}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-3 py-2 font-semibold text-xs ${inputSource === "file" ? "border-brand-500 bg-brand-500/10 text-brand-700 dark:text-brand-300" : "border-border bg-card text-foreground"}`}
              disabled={isRecording || isSaving || isPreparing}
              onClick={() => changeSource("file")}
              type="button"
            >
              <FileUp aria-hidden="true" size={16} /> {t("Nhập file âm thanh")}
            </button>
          </div>
        </div>

        <div className="clone-locked space-y-3" inert={!agreed}>
          {/* Bước 2: thu âm hoặc nhập mẫu */}
          <div className="studio-tab-card space-y-2.5 rounded-[14px] border border-border bg-card p-4 shadow-sm">
            <div className="studio-section-heading flex items-center gap-2 border-border/60 border-b pb-2.5">
              {stepBadge(2)}
              <h3 className="flex-1 font-bold text-foreground text-sm">
                {inputSource === "recording"
                  ? t("Thu âm đoạn mẫu")
                  : t("Chọn đoạn giọng mẫu")}
              </h3>
              {inputSource === "recording" && (
                <span className="font-bold font-mono text-foreground text-sm">
                  {String(Math.floor(recordSeconds / 60)).padStart(2, "0")}:
                  {String(recordSeconds % 60).padStart(2, "0")}
                </span>
              )}
              {inputSource === "recording" &&
                (isRecording ? (
                  <button
                    className="flex animate-pulse items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 font-semibold text-white text-xs"
                    onClick={stopRecording}
                    type="button"
                  >
                    <Square className="h-3.5 w-3.5 fill-white" />
                    {t("Dừng")}
                  </button>
                ) : (
                  <button
                    className="flex items-center gap-1.5 rounded-lg bg-rose-500 px-3 py-1.5 font-semibold text-white text-xs disabled:cursor-not-allowed"
                    disabled={!canRecord}
                    onClick={startRecording}
                    type="button"
                  >
                    <Mic className="h-3.5 w-3.5" />
                    {audioFile ? t("Thu lại") : t("Thu âm")}
                  </button>
                ))}
            </div>
            {inputSource === "file" ? (
              <div className="space-y-2">
                <input
                  accept={SOURCE_ACCEPT}
                  aria-label={t("Chọn file âm thanh làm mẫu giọng")}
                  className="hidden"
                  disabled={isSaving || isPreparing}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    handleFileSelected(file);
                  }}
                  ref={fileInputRef}
                  type="file"
                />
                <button
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-border border-dashed bg-secondary/30 p-4 font-semibold text-foreground text-sm hover:bg-secondary disabled:opacity-50"
                  disabled={isSaving || isPreparing}
                  onClick={() => fileInputRef.current?.click()}
                  type="button"
                >
                  <FileUp aria-hidden="true" size={18} />
                  {isPreparing
                    ? t("Đang chuẩn bị đoạn mẫu…")
                    : t("Chọn file {0} từ máy", SOURCE_FORMATS)}
                </button>
                {sourceFileName && (
                  <p className="break-all text-[12px] text-muted-foreground">
                    {sourceFileName}
                  </p>
                )}
                <p className="text-[12px] text-muted-foreground">
                  {t(
                    "Một người nói rõ, không nhạc nền. File dài thì chọn đoạn ở dạng sóng bên dưới."
                  )}
                </p>
              </div>
            ) : (
              <>
                <p className="clone-sample select-text rounded-lg border border-border/60 bg-secondary/30 px-3 py-2 font-semibold text-foreground text-sm leading-relaxed">
                  {t(
                    "“Đây là giọng nói của tôi. Tôi đồng ý tạo giọng đọc AI để kể những câu chuyện thật ý nghĩa!”"
                  )}
                </p>
                <p className="text-[12px] text-muted-foreground">
                  {t("Đọc tự nhiên 3–8 giây ở nơi yên tĩnh.")}
                </p>
                <label className="flex items-center gap-2 text-[12px] text-muted-foreground">
                  <Mic aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="shrink-0">{t("Micro:")}</span>
                  <select
                    aria-label={t("Chọn micro để thu âm")}
                    className="min-w-0 flex-1 truncate rounded-lg border border-border bg-card px-2 py-1 text-foreground text-xs"
                    disabled={isRecording || isSaving || isPreparing}
                    onChange={(event) => chooseMic(event.target.value)}
                    onFocus={unlockMicrophones}
                    onPointerDown={unlockMicrophones}
                    value={activeMicId}
                  >
                    <option value="">
                      {isListingMics
                        ? t("Đang tìm micro…")
                        : t("Micro mặc định của hệ thống")}
                    </option>
                    {micDevices.map((device, index) => (
                      <option key={device.deviceId} value={device.deviceId}>
                        {device.label || t("Micro {0}", String(index + 1))}
                      </option>
                    ))}
                  </select>
                </label>
                {micIssue && <MicIssueNotice issue={micIssue} />}
              </>
            )}
            {reference && selection && (
              <>
                <ReferenceTrimmer
                  disabled={isSaving || isPreparing || savedVoice !== null}
                  onChange={setSelection}
                  sampleRate={reference.sampleRate}
                  samples={reference.samples}
                  selection={selection}
                />
                {reference.sourceDuration !== null &&
                  reference.sourceDuration >
                    reference.samples.length / reference.sampleRate + 1 && (
                    <p className="text-[12px] text-muted-foreground">
                      {t("File dài, chỉ hiện")} {REF_EDIT_MAX_SECONDS / 60}{" "}
                      {t("phút đầu để chọn đoạn.")}
                    </p>
                  )}
                {savedVoice && (
                  <p className="text-[12px] text-muted-foreground">
                    {t("Muốn chọn đoạn khác: bấm “Bỏ giọng này” ở bước 3.")}
                  </p>
                )}
              </>
            )}
            {audioPreviewUrl && (
              <div className="flex items-center gap-2">
                <Volume2 className="h-3.5 w-3.5 shrink-0 text-brand-500" />
                {/* biome-ignore lint/a11y/useMediaCaption: bản ghi tham chiếu người dùng chọn, có nút nghe thử */}
                <audio className="h-8 flex-1" controls src={audioPreviewUrl} />
                {audioDuration !== null && (
                  <span className="font-mono text-[12px]">
                    {audioDuration.toFixed(1)}s
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Bước 3: kiểm tra & lưu */}
          <div
            className={`studio-tab-card space-y-2.5 rounded-[14px] border border-border bg-card p-4 shadow-sm ${audioFile ? "" : "opacity-50"}`}
          >
            <div className="studio-section-heading flex items-center gap-2 border-border/60 border-b pb-2.5">
              {stepBadge(3)}
              <h3 className="font-bold text-foreground text-sm">
                {t("Tạo & lưu giọng")}
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <input
                aria-label={t("Tên giọng")}
                className="min-w-0 flex-1 rounded-lg border border-border/80 bg-background px-2.5 py-1.5 outline-none focus:border-brand-500"
                disabled={isSaving}
                onChange={(e) => setVoiceName(e.target.value)}
                placeholder={t("Tên giọng")}
                type="text"
                value={voiceName}
              />
              <label className="flex shrink-0 cursor-pointer items-center gap-1.5">
                <input
                  checked={denoise}
                  disabled={isSaving}
                  onChange={(e) => setDenoise(e.target.checked)}
                  type="checkbox"
                />
                {t("Khử ồn")}
              </label>
            </div>
            <p className="text-[12px] text-muted-foreground">
              {t(
                "Giọng và cam kết chỉ lưu trên máy của bạn. Tạo xong nghe thử ở khung bên phải; không ưng thì bỏ và chọn lại đoạn mẫu."
              )}
            </p>
            <button
              className="studio-primary flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white text-xs disabled:cursor-not-allowed disabled:opacity-50"
              disabled={
                !(
                  audioFile &&
                  agreed &&
                  voiceName.trim() &&
                  consent?.terms_version
                ) ||
                isSaving ||
                isPreparing ||
                isRecording ||
                isDiscarding ||
                savedVoice !== null
              }
              onClick={handleSave}
              type="button"
            >
              {savedVoice ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <ShieldCheck className="h-4 w-4" />
              )}
              {saveLabel}
            </button>
            {savedVoice && (
              <>
                <p className="text-[12px] text-muted-foreground" role="status">
                  {t("Đã lưu “")}
                  {savedVoice}
                  {t(
                    "”. Chọn giọng này ở TTS Studio, Hội thoại hoặc gọi API với voice_id = “"
                  )}
                  {savedVoice}”.
                </p>
                {refWarnings.length > 0 && (
                  <ul className="space-y-0.5 text-[12px] text-amber-600">
                    {refWarnings.map((code) => (
                      <li key={code}>{refWarningText(code)}</li>
                    ))}
                  </ul>
                )}
                <button
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-secondary px-4 py-1.5 font-semibold text-foreground text-xs hover:bg-secondary/70 disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={isDiscarding || isGenerating}
                  onClick={handleDiscard}
                  type="button"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {isDiscarding
                    ? t("Đang bỏ giọng…")
                    : t("Không ưng? Bỏ giọng này, chọn lại đoạn mẫu")}
                </button>
              </>
            )}
            {saveError && (
              <p className="text-rose-600 text-xs" role="alert">
                {saveError}
              </p>
            )}
          </div>
        </div>

        {/* Cột phải: nghe thử giọng vừa tạo */}
      </div>
      <div
        className="studio-tab-card studio-span-7 clone-preview flex flex-col space-y-2.5 rounded-[14px] border border-border bg-card p-4 shadow-sm"
        inert={!agreed}
      >
        <div className="studio-section-heading flex items-center gap-2 border-border/60 border-b pb-2.5">
          <Save className="h-4 w-4 text-brand-500" />
          <h3 className="flex-1 font-bold text-foreground text-sm">
            {t("Nghe thử giọng vừa tạo")}
          </h3>
          <span className="text-[12px] text-muted-foreground">
            {t("Tốc độ")} {speed.toFixed(2)}x
          </span>
          <input
            aria-label={t("Tốc độ")}
            className="h-1.5 w-28 cursor-pointer appearance-none rounded-lg bg-secondary accent-brand-500"
            max="1.5"
            min="0.75"
            onChange={(e) => setSpeed(Number.parseFloat(e.target.value))}
            step="0.05"
            type="range"
            value={speed}
          />
        </div>
        <EmotionBar
          disabled={isGenerating || !savedVoice}
          onInsertTag={caret.insertTag}
        />
        {!savedVoice && (
          <p className="text-[12px] text-muted-foreground">
            {t(
              "Chọn đoạn mẫu rồi bấm “Tạo giọng & nghe thử” ở bước 3 để đọc thử câu bên dưới."
            )}
          </p>
        )}
        <textarea
          className="w-full resize-none rounded-xl border border-border/80 bg-secondary/20 p-3 text-[14px] text-foreground leading-relaxed outline-none focus:border-brand-500"
          disabled={isGenerating || !savedVoice}
          onChange={(e) => setTargetText(e.target.value)}
          onFocus={caret.onFocus}
          ref={caret.textareaRef}
          rows={3}
          value={targetText}
        />
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-amber-700 text-xs dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
          <strong>
            {t(
              "Khi đăng tải công khai, phải ghi rõ “giọng đọc được tạo bằng AI”."
            )}
          </strong>
        </div>
        <button
          className="studio-primary flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-brand-500 to-teal-600 px-6 py-2.5 font-bold text-sm text-white disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!(savedVoice && targetText.trim()) || isGenerating}
          onClick={handleGenerate}
          type="button"
        >
          <Sparkles className="h-4 w-4" />
          {isGenerating ? t("Đang đọc...") : t("Đọc thử")}
        </button>
        {errorMessage && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-rose-600 text-xs dark:text-rose-400">
            <AlertTriangle className="h-4 w-4 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
        {outputUrl && (
          <div className="flex items-center gap-2">
            {/* biome-ignore lint/a11y/useMediaCaption: audio tổng hợp, văn bản nằm ngay ô trên */}
            <audio className="h-9 flex-1" controls src={outputUrl} />
            <button
              className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 py-1.5 font-medium text-foreground text-xs"
              onClick={() => handleDownload("wav")}
              type="button"
            >
              <Download className="h-3.5 w-3.5 text-brand-500" />
              WAV
            </button>
            <button
              className="flex items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 py-1.5 font-medium text-foreground text-xs"
              onClick={() => handleDownload("mp3")}
              type="button"
            >
              <Download className="h-3.5 w-3.5 text-cyan-500" />
              MP3
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
