import { localize, t, type UiLanguage, uiLanguage } from "@/i18n";
import type {
  DownloadState,
  ModelFamily,
  ModelOption,
  PdfExtractionResult,
  VoiceOption,
} from "./types";

export interface HealthResponse {
  backend?: string;
  device?: string;
  engine: string;
  /** Ngôn ngữ mô hình đọc được (Supertonic); rỗng với VieNeu. */
  languages?: LanguageOption[];
  /** Câu mô tả trạng thái để hiển thị trên màn hình chờ. */
  message?: string;
  precision?: string;
  sample_rate: number;
  /** "loading" khi máy chủ đã mở cổng nhưng mô hình chưa nạp xong, "ok", hoặc "error". */
  status: string;
  supports_cloning?: boolean;
  /** Mô hình hiểu thẻ cảm xúc không (Kokoro: không). */
  supports_emotions?: boolean;
  /** Mỗi lần tạo ngữ điệu khác nhau, nên seed cố định có tác dụng (Kokoro: không). */
  supports_seed?: boolean;
}

export interface LanguageOption {
  code: string;
  name: string;
}

// Ngon ngu nguoi dung chon cho mo hinh doc nhieu ngon ngu (Supertonic). Gui kem moi
// request doc; null = server tu nhan theo chu. VieNeu bo qua tham so nay. Dat qua
// ModelCapsProvider (model-caps.tsx) de khoi truyen props qua tung tab.
let requestLanguage: string | null = null;

export function setRequestLanguage(code: string | null): void {
  requestLanguage = code || null;
}

export function getRequestLanguage(): string | null {
  return requestLanguage;
}

export interface SynthesisResult {
  blob: Blob;
  durationSeconds: number;
  elapsedSeconds: number;
  rtf?: number;
  sampleRate: number;
}

const clean = (url: string) => url.replace(/\/+$/, "");

export async function checkServerHealth(
  apiUrl: string,
  signal?: AbortSignal
): Promise<HealthResponse> {
  return fetchStartupJson<HealthResponse>(`${clean(apiUrl)}/health`, signal);
}

// Bound the entire request, including the response body. Never follow a timed-out
// health check with an unbounded /voices request: that prevents the next poll.
async function fetchStartupJson<T>(
  url: string,
  signal?: AbortSignal,
  init: RequestInit = {}
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) {
    controller.abort();
  }
  const timeoutId = setTimeout(abort, 10_000);
  try {
    const res = await fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json" },
      ...init,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${res.statusText}`);
    }
    return localize(await res.json());
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener("abort", abort);
  }
}

export async function fetchVoices(
  apiUrl: string,
  signal?: AbortSignal
): Promise<VoiceOption[]> {
  return fetchStartupJson<VoiceOption[]>(`${clean(apiUrl)}/voices`, signal);
}

export interface ServerPortSettings {
  active_port: number;
  port: number;
}

export function fetchServerPort(
  apiUrl: string,
  signal?: AbortSignal
): Promise<ServerPortSettings> {
  return fetchStartupJson(`${clean(apiUrl)}/api/settings/server-port`, signal);
}

export function saveServerPort(
  apiUrl: string,
  port: number
): Promise<ServerPortSettings> {
  return fetchStartupJson(
    `${clean(apiUrl)}/api/settings/server-port`,
    undefined,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ port }),
    }
  );
}

export interface GpuMemoryInfo {
  /** true khi đang chạy mô hình GPU (PyTorch/CUDA). */
  available: boolean;
  effective_limit_gb?: number;
  gpu_name?: string;
  graphs?: number;
  /** Mức người dùng đặt; null = tự động. */
  limit_gb: number | null;
  max_graphs?: number;
  min_gb: number;
  total_gb?: number;
  used_gb?: number | null;
}

export function fetchGpuMemory(
  apiUrl: string,
  signal?: AbortSignal
): Promise<GpuMemoryInfo> {
  return fetchStartupJson(`${clean(apiUrl)}/api/gpu/memory`, signal);
}

export function saveGpuMemory(
  apiUrl: string,
  limitGb: number | null
): Promise<GpuMemoryInfo> {
  return fetchStartupJson(`${clean(apiUrl)}/api/gpu/memory`, undefined, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ limit_gb: limitGb }),
  });
}

/** Tuỳ chọn giao diện lưu ở máy chủ: app desktop xoá localStorage mỗi lần tắt. */
export interface UiPrefs {
  /** Công tắc "Cho phép sửa từng câu". */
  allowSentenceEdit?: boolean;
  autoPlayOnGenerate?: boolean;
  defaultVoiceId?: string;
  /** Mã các giọng yêu thích, của mọi mô hình. */
  favoriteVoiceIds?: string[];
  /** Đã tắt gợi ý tải giọng nước ngoài. */
  foreignVoicesHintDismissed?: boolean;
  /** Ngôn ngữ giao diện; thiếu = chưa chọn, giao diện tự nhận theo máy. */
  language?: UiLanguage;
  playbackSpeed?: number;
  /** Hộp "Sửa từng câu": tự phát câu tiếp theo; thiếu = bật. */
  sentenceAutoNext?: boolean;
  silenceDuration?: number;
  /** Công tắc "Ổn định". */
  stableVoice?: boolean;
  theme?: "light" | "dark";
  /** Công tắc "Kèm phụ đề .srt". */
  withSubtitles?: boolean;
}

export function fetchUiPrefs(
  apiUrl: string,
  signal?: AbortSignal
): Promise<UiPrefs> {
  return fetchStartupJson(`${clean(apiUrl)}/api/ui/prefs`, signal);
}

export function saveUiPrefs(apiUrl: string, prefs: UiPrefs): Promise<UiPrefs> {
  return fetchStartupJson(`${clean(apiUrl)}/api/ui/prefs`, undefined, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(prefs),
  });
}

export interface PronunciationEntry {
  /** false = khớp mọi kiểu viết hoa/thường. */
  match_case: boolean;
  reading: string;
  word: string;
}

export interface PronunciationDictResponse {
  defaults?: PronunciationEntry[];
  entries: PronunciationEntry[];
  path: string;
}

async function pronunciationRequest<T>(
  url: string,
  init: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
  });
  if (!res.ok) {
    // FastAPI trả {"detail": "..."}: 400 = lỗi dữ liệu (câu tiếng Việt), 422 = sai kiểu.
    let detail = res.statusText;
    try {
      const body = localize(await res.json());
      if (typeof body.detail === "string") {
        detail = body.detail;
      }
    } catch {
      // giữ statusText
    }
    throw new Error(detail);
  }
  return localize(await res.json());
}

export function fetchPronunciations(
  apiUrl: string,
  signal?: AbortSignal
): Promise<PronunciationDictResponse> {
  return fetchStartupJson(`${clean(apiUrl)}/api/pronunciations`, signal);
}

export function savePronunciations(
  apiUrl: string,
  entries: PronunciationEntry[]
): Promise<PronunciationDictResponse> {
  return pronunciationRequest(`${clean(apiUrl)}/api/pronunciations`, {
    method: "PUT",
    body: JSON.stringify({ entries }),
  });
}

/** File Excel của danh sách từ, kèm trang hướng dẫn điền. */
export async function dictionaryToXlsx(
  apiUrl: string,
  entries: PronunciationEntry[]
): Promise<Blob> {
  const res = await fetch(`${clean(apiUrl)}/api/pronunciations/export-xlsx`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries }),
  });
  if (!res.ok) {
    throw new Error(res.statusText);
  }
  return res.blob();
}

/** Các dòng của file Excel, chưa kiểm tra nội dung. */
export async function readDictionaryXlsx(
  apiUrl: string,
  file: File
): Promise<string[][]> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${clean(apiUrl)}/api/pronunciations/read-xlsx`, {
    method: "POST",
    body: form,
  });
  const body = localize(await res.json().catch(() => null));
  if (!res.ok) {
    throw new Error(body?.detail || res.statusText);
  }
  return body.rows;
}

/** Văn bản sau khi thay theo `entries` (bản nháp chưa lưu). */
export async function previewPronunciations(
  apiUrl: string,
  text: string,
  entries: PronunciationEntry[],
  signal?: AbortSignal
): Promise<string> {
  const body = await pronunciationRequest<{ text: string }>(
    `${clean(apiUrl)}/api/pronunciations/preview`,
    { method: "POST", body: JSON.stringify({ text, entries }), signal }
  );
  return body.text;
}

export async function streamSpeechAudio(
  apiUrl: string,
  text: string,
  voiceId: string,
  onChunk: (chunk: Uint8Array) => void,
  signal?: AbortSignal
): Promise<void> {
  const cleanUrl = clean(apiUrl);
  const query = new URLSearchParams({
    text,
    voice_id: voiceId,
  });
  if (requestLanguage) {
    query.set("language", requestLanguage);
  }

  const response = await fetch(`${cleanUrl}/stream?${query.toString()}`, {
    method: "GET",
    signal,
  });

  if (!response.ok) {
    throw new Error(
      t("Lỗi máy chủ HTTP {0}: {1}", response.status, response.statusText)
    );
  }

  if (!response.body) {
    throw new Error(t("Không hỗ trợ luồng truyền (ReadableStream)."));
  }

  const reader = response.body.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value && value.length > 0) {
        onChunk(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function synthesizeSpeech(
  apiUrl: string,
  params: {
    text: string;
    voiceId?: string;
    speed?: number;
    temperature?: number;
    silenceDuration?: number;
    format?: "wav" | "mp3";
    /** false khi text đã thay sẵn theo từ điển phát âm (nút "Nghe thử"). */
    usePronunciationDict?: boolean;
  },
  signal?: AbortSignal
): Promise<SynthesisResult> {
  const cleanUrl = clean(apiUrl);
  const response = await fetch(`${cleanUrl}/api/tts/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: params.text,
      voice_id: params.voiceId || null,
      language: requestLanguage,
      speed: params.speed || 1.0,
      temperature: params.temperature ?? 0.8,
      silence_duration: params.silenceDuration ?? 0.2,
      format: params.format || "wav",
      use_pronunciation_dict: params.usePronunciationDict ?? true,
    }),
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      t("Lỗi tổng hợp giọng nói: {0}", errorText || response.statusText)
    );
  }

  const durationSec = Number.parseFloat(
    response.headers.get("X-Duration-Seconds") || "0"
  );
  const elapsedSec = Number.parseFloat(
    response.headers.get("X-Elapsed-Seconds") || "0"
  );
  const rtf = Number.parseFloat(response.headers.get("X-RTF") || "0");
  const sampleRate = Number.parseInt(
    response.headers.get("X-Sample-Rate") || "48000",
    10
  );
  const blob = await response.blob();

  return {
    blob,
    durationSeconds: durationSec,
    elapsedSeconds: elapsedSec,
    rtf,
    sampleRate,
  };
}

export interface ConsentInfo {
  rights_statement: string;
  terms_version: string;
}

export async function fetchConsentInfo(apiUrl: string): Promise<ConsentInfo> {
  const response = await fetch(`${clean(apiUrl)}/api/voices/consent`);
  if (!response.ok) {
    throw new Error(t("Không đọc được cam kết quyền giọng từ máy chủ."));
  }
  return localize(await response.json());
}

export async function addCustomVoice(
  apiUrl: string,
  params: {
    name: string;
    audioFile: File | Blob;
    denoise?: boolean;
    inputSource: "recording" | "file";
    rightsConfirmed: boolean;
    rightsVersion: string;
  }
): Promise<{
  voice_id: string;
  /** Đoạn mẫu máy chủ đã chọn (apps/ref_prep.py); null nếu không chuẩn bị được. */
  reference?: { warnings: string[]; output_seconds: number } | null;
}> {
  const cleanUrl = clean(apiUrl);
  const formData = new FormData();
  formData.append("name", params.name);
  formData.append("ref_audio", params.audioFile, "reference_audio.wav");
  formData.append("denoise", params.denoise === false ? "false" : "true");
  formData.append("input_source", params.inputSource);
  formData.append("rights_confirmed", String(params.rightsConfirmed));
  formData.append("rights_version", params.rightsVersion);

  const response = await fetch(`${cleanUrl}/api/voices/custom`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const err = localize(await response.json().catch(() => null));
    throw new Error(err?.detail || t("Không lưu được giọng tuỳ chỉnh."));
  }

  return localize(await response.json());
}

export async function deleteCustomVoice(
  apiUrl: string,
  name: string
): Promise<void> {
  const cleanUrl = clean(apiUrl);
  const response = await fetch(
    `${cleanUrl}/api/voices/custom/${encodeURIComponent(name)}`,
    { method: "DELETE" }
  );

  if (!response.ok) {
    const err = localize(await response.json().catch(() => null));
    throw new Error(err?.detail || t("Không xoá được giọng tuỳ chỉnh."));
  }
}

/** Câu mẫu đọc bằng giọng `voiceId` - backend cache trên đĩa nên lần sau phát ngay. */
export async function fetchVoicePreview(
  apiUrl: string,
  voiceId: string,
  signal?: AbortSignal
): Promise<Blob> {
  const cleanUrl = clean(apiUrl);
  const query = new URLSearchParams({ voice_id: voiceId });
  // Mo hinh nhieu ngon ngu doc cau mau bang ngon ngu dang chon.
  if (requestLanguage) {
    query.set("language", requestLanguage);
  }
  const response = await fetch(`${cleanUrl}/api/voices/preview?${query}`, {
    signal,
  });

  if (!response.ok) {
    const err = localize(await response.json().catch(() => null));
    throw new Error(err?.detail || t("Không nghe thử được giọng này."));
  }

  return await response.blob();
}

export async function conversationToHistory(
  apiUrl: string,
  params: {
    script: string;
    voiceName: string;
    speakerMapping: Record<string, string>;
    silenceDuration: number;
    speed: number;
    temperature: number;
  },
  signal?: AbortSignal
): Promise<{
  entry: HistoryApiEntry;
  elapsedSeconds: number;
  turnsCount: number;
}> {
  const response = await fetch(
    `${clean(apiUrl)}/api/tts/conversation-to-history`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        script: params.script,
        voice_name: params.voiceName,
        speaker_mapping: params.speakerMapping,
        language: requestLanguage,
        silence_duration: params.silenceDuration,
        speed: params.speed,
        temperature: params.temperature,
      }),
      signal,
    }
  );
  if (!response.ok) {
    throw new Error(
      t("Lỗi tạo hội thoại: {0}", await detailOf(response, response.statusText))
    );
  }
  const body = localize(await response.json());
  return {
    entry: body.entry,
    elapsedSeconds: body.elapsed_seconds,
    turnsCount: body.turns_count,
  };
}

export async function extractPdfText(
  apiUrl: string,
  file: File | Blob,
  filename: string
): Promise<PdfExtractionResult> {
  const cleanUrl = clean(apiUrl);
  const formData = new FormData();
  formData.append("file", file, filename);

  const response = await fetch(`${cleanUrl}/api/pdf/extract`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    // FastAPI trả {"detail": "..."} - hiện câu tiếng Việt, không in nguyên JSON.
    const raw = await response.text();
    let detail = raw || response.statusText;
    try {
      const body = localize(JSON.parse(raw));
      if (typeof body.detail === "string") {
        detail = body.detail;
      }
    } catch {
      // giữ nguyên văn bản gốc
    }
    throw new Error(detail);
  }

  return localize(await response.json());
}

export async function convertToMp3(
  apiUrl: string,
  wavBlob: Blob
): Promise<Blob> {
  const cleanUrl = clean(apiUrl);
  const formData = new FormData();
  formData.append("file", wavBlob, "audio.wav");

  const response = await fetch(`${cleanUrl}/api/audio/mp3`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(t("Không thể chuyển đổi sang định dạng MP3."));
  }

  return await response.blob();
}

export async function fetchModels(apiUrl: string): Promise<{
  current: any;
  families: ModelFamily[];
  models: ModelOption[];
}> {
  const cleanUrl = clean(apiUrl);
  const response = await fetch(`${cleanUrl}/api/models`, { method: "GET" });
  if (!response.ok) {
    throw new Error(t("Không thể lấy danh sách mô hình."));
  }
  return localize(await response.json());
}

export async function switchModel(
  apiUrl: string,
  modelName: string,
  device = "auto"
): Promise<{ status: string; current: any }> {
  const cleanUrl = clean(apiUrl);
  const response = await fetch(`${cleanUrl}/api/models/load`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model_name: modelName, device }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(t("Lỗi chuyển đổi mô hình: {0}", err));
  }

  return localize(await response.json());
}

export async function startModelDownload(
  apiUrl: string,
  modelId: string,
  autoApply = true,
  pack: string | null = null
): Promise<void> {
  const cleanUrl = clean(apiUrl);
  const response = await fetch(`${cleanUrl}/api/models/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model_id: modelId, auto_apply: autoApply, pack }),
  });

  if (!response.ok) {
    // 409 = đã có việc tải khác đang chạy; backend gửi kèm câu tiếng Việt.
    const err = localize(await response.json().catch(() => null));
    throw new Error(err?.detail || t("Không bắt đầu được việc tải mô hình."));
  }
}

/** Cài mô hình hoặc bộ hỗ trợ GPU từ file zip/thư mục trên máy này. */
export async function startOfflinePackInstall(
  apiUrl: string,
  path: string
): Promise<void> {
  const response = await fetch(`${clean(apiUrl)}/api/models/install-pack`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
  });
  if (!response.ok) {
    const err = localize(await response.json().catch(() => null));
    throw new Error(err?.detail || t("Không bắt đầu được việc cài."));
  }
}

export async function fetchDownloadStatus(
  apiUrl: string
): Promise<DownloadState> {
  const cleanUrl = clean(apiUrl);
  const response = await fetch(`${cleanUrl}/api/models/download`, {
    method: "GET",
  });
  if (!response.ok) {
    throw new Error(t("Không đọc được tiến trình tải."));
  }
  return localize(await response.json());
}

export async function cancelModelDownload(apiUrl: string): Promise<void> {
  const cleanUrl = clean(apiUrl);
  const response = await fetch(`${cleanUrl}/api/models/download/cancel`, {
    method: "POST",
  });
  if (!response.ok) {
    const err = localize(await response.json().catch(() => null));
    throw new Error(err?.detail || t("Không huỷ được việc tải."));
  }
}

// ---------------------------------------------------------------------------
// Phu de (SRT) + lich su luu tren o dia
// ---------------------------------------------------------------------------

export async function detailOf(
  response: Response,
  fallback: string
): Promise<string> {
  const raw = await response.text().catch(() => "");
  try {
    const body = localize(JSON.parse(raw));
    if (typeof body.detail === "string") {
      return body.detail;
    }
  } catch {
    // khong phai JSON
  }
  return raw || fallback;
}

export interface SubtitleCue {
  end: number;
  start: number;
  text: string;
}

/** Tao giong kem phu de: server doc theo tung cau de do moc thoi gian that. */
export async function synthesizeSpeechWithSubtitles(
  apiUrl: string,
  params: {
    text: string;
    voiceId?: string;
    speed?: number;
    temperature?: number;
    format?: "wav" | "mp3";
  },
  signal?: AbortSignal
): Promise<SynthesisResult & { cues: SubtitleCue[]; srt: string }> {
  const response = await fetch(
    `${clean(apiUrl)}/api/tts/generate-with-subtitles`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: params.text,
        voice_id: params.voiceId || null,
        language: requestLanguage,
        speed: params.speed || 1.0,
        temperature: params.temperature ?? 0.8,
        format: params.format || "wav",
      }),
      signal,
    }
  );
  if (!response.ok) {
    throw new Error(
      t(
        "Lỗi tổng hợp giọng nói: {0}",
        await detailOf(response, response.statusText)
      )
    );
  }
  const body = localize(await response.json());
  const bytes = Uint8Array.from(atob(body.audio_base64), (c) =>
    c.charCodeAt(0)
  );
  return {
    blob: new Blob([bytes], {
      type: body.format === "mp3" ? "audio/mpeg" : "audio/wav",
    }),
    durationSeconds: body.duration_seconds,
    elapsedSeconds: body.elapsed_seconds,
    rtf: body.rtf,
    sampleRate: body.sample_rate,
    srt: body.srt,
    cues: body.cues,
  };
}

export interface GenerateToHistoryResult {
  durationSeconds: number;
  elapsedSeconds: number;
  entry: HistoryApiEntry;
  rtf: number;
  sampleRate: number;
  srt: string | null;
}

/**
 * Tạo giọng rồi để server lưu thẳng vào lịch sử trên ổ đĩa; chỉ nhận thông tin mục
 * lịch sử, audio phát/tải qua URL. Không đưa cả khối audio vào trình duyệt: bài
 * ~2 giờ (~690 MB WAV) làm cửa sổ app trắng khi trình duyệt vừa giữ, vừa phát,
 * vừa tải ngược nó lên để lưu lịch sử (người dùng báo, 2026-09).
 */
export async function generateToHistory(
  apiUrl: string,
  params: {
    text: string;
    voiceId?: string;
    voiceName?: string;
    speed?: number;
    temperature?: number;
    silenceDuration?: number;
    subtitles?: boolean;
    /** Ghi lại vị trí từng câu để sau này sửa riêng một câu. */
    editable?: boolean;
    seed?: number;
  },
  signal?: AbortSignal
): Promise<GenerateToHistoryResult> {
  const response = await fetch(`${clean(apiUrl)}/api/tts/generate-to-history`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: params.text,
      voice_id: params.voiceId || null,
      language: requestLanguage,
      voice_name: params.voiceName || "",
      speed: params.speed || 1.0,
      temperature: params.temperature ?? 0.8,
      silence_duration: params.silenceDuration ?? 0.2,
      subtitles: params.subtitles ?? false,
      editable: params.editable ?? false,
      mode: "tts",
      seed: params.seed ?? null,
    }),
    signal,
  });
  if (!response.ok) {
    const err = localize(await response.json().catch(() => null));
    throw new Error(
      t("Lỗi tổng hợp giọng nói: {0}", err?.detail || response.statusText)
    );
  }
  return toHistoryResult(localize(await response.json()));
}

export interface SrtCue {
  end: number;
  start: number;
  text: string;
}

/** Doc truoc file phu de de hien danh sach cau (server kiem tra dinh dang). */
export async function parseSrt(
  apiUrl: string,
  srt: string
): Promise<{ cues: SrtCue[]; durationSeconds: number }> {
  const response = await fetch(`${clean(apiUrl)}/api/srt/parse`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ srt }),
  });
  if (!response.ok) {
    throw new Error(await detailOf(response, t("Không đọc được file phụ đề.")));
  }
  const body = localize(await response.json());
  return { cues: body.cues, durationSeconds: body.duration_seconds };
}

export interface DubStats {
  cues: number;
  max_push_seconds: number;
  pushed: number;
  sped_up: number;
}

/**
 * Long tieng theo moc phu de: server doc tung cau, khop vao moc (tang toc toi da
 * 1,5x, tran thi day cau sau lui) va luu thang mot file dai dung timeline vao lich su.
 */
export async function dubSrtToHistory(
  apiUrl: string,
  params: { srt: string; voiceId?: string; voiceName?: string; speed?: number },
  signal?: AbortSignal
): Promise<GenerateToHistoryResult & { stats: DubStats }> {
  const response = await fetch(`${clean(apiUrl)}/api/tts/dub-srt-to-history`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      srt: params.srt,
      voice_id: params.voiceId || null,
      language: requestLanguage,
      voice_name: params.voiceName || "",
      speed: params.speed || 1.0,
    }),
    signal,
  });
  if (!response.ok) {
    throw new Error(
      t("Lỗi lồng tiếng: {0}", await detailOf(response, response.statusText))
    );
  }
  const body = localize(await response.json());
  return { ...toHistoryResult(body), stats: body.stats };
}

// biome-ignore lint/suspicious/noExplicitAny: JSON tu server
function toHistoryResult(body: any): GenerateToHistoryResult {
  return {
    entry: body.entry,
    sampleRate: body.sample_rate,
    durationSeconds: body.duration_seconds,
    elapsedSeconds: body.elapsed_seconds,
    rtf: body.rtf,
    srt: body.srt ?? null,
  };
}

export interface HistoryApiEntry {
  audio_url: string;
  duration_seconds: number;
  editable?: boolean;
  format: "wav" | "mp3";
  has_subtitles: boolean;
  id: string;
  mode: string;
  model?: string;
  speed?: number;
  subtitles_url?: string;
  text: string;
  timestamp: number;
  voice_id: string;
  voice_name: string;
}

export async function fetchHistory(apiUrl: string): Promise<HistoryApiEntry[]> {
  const response = await fetch(`${clean(apiUrl)}/api/history`, {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không đọc được danh sách bản đã tạo."))
    );
  }
  return localize(await response.json()).entries;
}

export interface HistoryInfo {
  bytes: number;
  count: number;
  disk_free: number | null;
  folder: string;
  /** Lich su qua lon hoac o dia sap day: nen nhac nguoi dung don bot. */
  warn: boolean;
}

export async function fetchHistoryInfo(
  apiUrl: string,
  signal?: AbortSignal
): Promise<HistoryInfo> {
  const response = await fetch(`${clean(apiUrl)}/api/history/info`, {
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không đọc được danh sách bản đã tạo."))
    );
  }
  return localize(await response.json());
}

export async function openHistoryFolder(apiUrl: string): Promise<void> {
  const response = await fetch(`${clean(apiUrl)}/api/history/open-folder`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không mở được thư mục bản đã tạo."))
    );
  }
}

export async function saveHistory(
  apiUrl: string,
  entry: {
    audio: Blob;
    durationSeconds: number;
    format: "wav" | "mp3";
    mode: string;
    subtitles?: string;
    text: string;
    voiceId: string;
    voiceName: string;
  }
): Promise<HistoryApiEntry> {
  const form = new FormData();
  form.append("audio", entry.audio, `audio.${entry.format}`);
  form.append("text", entry.text);
  form.append("voice_id", entry.voiceId);
  form.append("voice_name", entry.voiceName);
  form.append("duration_seconds", String(entry.durationSeconds || 0));
  form.append("format", entry.format);
  form.append("mode", entry.mode);
  if (entry.subtitles) {
    form.append("subtitles", entry.subtitles);
  }
  const response = await fetch(`${clean(apiUrl)}/api/history`, {
    method: "POST",
    body: form,
  });
  if (!response.ok) {
    throw new Error(await detailOf(response, t("Không lưu được bản đã tạo.")));
  }
  return localize(await response.json());
}

export async function deleteHistory(apiUrl: string, id: string): Promise<void> {
  const response = await fetch(
    `${clean(apiUrl)}/api/history/${encodeURIComponent(id)}`,
    { method: "DELETE" }
  );
  // 404 = da bi xoa (vd. tu don khi vuot gioi han) -> coi nhu thanh cong.
  if (!response.ok && response.status !== 404) {
    throw new Error(await detailOf(response, t("Không xoá được bản này.")));
  }
}

/** Mo thu muc chua file cua muc lich su (tren may chay server), chon san file do. */
export async function revealHistory(apiUrl: string, id: string): Promise<void> {
  const response = await fetch(
    `${clean(apiUrl)}/api/history/${encodeURIComponent(id)}/reveal`,
    { method: "POST" }
  );
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không mở được thư mục chứa file."))
    );
  }
}

export async function clearHistory(apiUrl: string): Promise<void> {
  const response = await fetch(`${clean(apiUrl)}/api/history`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không xoá được các bản đã tạo."))
    );
  }
}

// ---- Cho may khac truy cap (LAN) + khoa API ----

export interface RemoteAccessInfo {
  /** IPv4 trong mang LAN cua may nay. */
  addresses: string[];
  api_key: string;
  /** Da luu "bat" (ap dung tu lan mo app sau neu listening_all con false). */
  enabled: boolean;
  /** Server hien dang lang nghe 0.0.0.0 (may khac ket noi toi duoc). */
  listening_all: boolean;
  port: number;
  /** IP card mang chinh (theo bang dinh tuyen); null neu khong co mang. */
  primary_address: string | null;
}

async function remoteAccessCall(
  url: string,
  init: RequestInit,
  fallback: string
): Promise<RemoteAccessInfo> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(await detailOf(response, fallback));
  }
  return localize(await response.json());
}

export function fetchRemoteAccess(
  apiUrl: string,
  signal?: AbortSignal
): Promise<RemoteAccessInfo> {
  return remoteAccessCall(
    `${clean(apiUrl)}/api/remote-access`,
    { signal },
    t("Không đọc được cài đặt truy cập từ máy khác.")
  );
}

export function saveRemoteAccess(
  apiUrl: string,
  enabled: boolean
): Promise<RemoteAccessInfo> {
  return remoteAccessCall(
    `${clean(apiUrl)}/api/remote-access`,
    {
      body: JSON.stringify({ enabled }),
      headers: { "Content-Type": "application/json" },
      method: "PUT",
    },
    t("Không lưu được cài đặt truy cập từ máy khác.")
  );
}

export function regenerateRemoteKey(apiUrl: string): Promise<RemoteAccessInfo> {
  return remoteAccessCall(
    `${clean(apiUrl)}/api/remote-access/regenerate-key`,
    { method: "POST" },
    t("Không tạo được khoá mới.")
  );
}

// ---- Phien ban + kiem tra ban moi (chi bao, khong tu tai) ----

export interface AppUpdateInfo {
  checked_at: number | null;
  /** Phien ban dang chay. */
  current: string;
  /** Tu kiem tra khi mo app (tat duoc trong Cai dat). */
  enabled: boolean;
  /** Loi mang khi hoi GitHub; giao dien chi hien khi nguoi dung tu bam kiem tra. */
  error: string | null;
  /** Tên các nhóm thay đổi (tiêu đề ### của ghi chú phát hành). */
  highlights?: string[];
  /** Tải và cài ngay trong app được (Windows, bản cài bằng bộ cài). */
  installable?: boolean;
  latest: string | null;
  newer: boolean;
  published_at: string | null;
  /** Người dùng đã bấm "Để sau" ở hộp thoại của đúng bản này. */
  skipped?: boolean;
  /** Trang phat hanh de tai ban moi. */
  url: string;
}

export async function checkAppUpdate(
  apiUrl: string,
  force = false,
  signal?: AbortSignal
): Promise<AppUpdateInfo> {
  const response = await fetch(
    `${clean(apiUrl)}/api/app/update${force ? "?force=true" : ""}`,
    { signal }
  );
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không kiểm tra được bản mới."))
    );
  }
  return localize(await response.json());
}

export async function saveUpdateCheck(
  apiUrl: string,
  enabled: boolean
): Promise<boolean> {
  const response = await fetch(`${clean(apiUrl)}/api/app/update-check`, {
    body: JSON.stringify({ enabled }),
    headers: { "Content-Type": "application/json" },
    method: "PUT",
  });
  if (!response.ok) {
    throw new Error(await detailOf(response, t("Không lưu được cài đặt.")));
  }
  const body = localize(await response.json());
  return body.enabled === true;
}

/** "Để sau": không bật hộp thoại cập nhật cho bản này nữa. */
export async function skipAppUpdate(
  apiUrl: string,
  version: string
): Promise<void> {
  const response = await fetch(`${clean(apiUrl)}/api/app/update-skip`, {
    body: JSON.stringify({ version }),
    headers: { "Content-Type": "application/json" },
    method: "PUT",
  });
  if (!response.ok) {
    throw new Error(await detailOf(response, t("Không lưu được.")));
  }
}

// ---- Tu cap nhat (Windows): tai bo cai ban moi roi cai de ----

export interface UpdateDownloadState {
  downloaded?: number;
  error?: string;
  state: "idle" | "downloading" | "ready" | "error" | "installing";
  total?: number;
  version?: string;
}

async function updateRequest(
  apiUrl: string,
  method: "GET" | "POST" | "DELETE",
  path: string,
  fallback: string
): Promise<UpdateDownloadState> {
  const response = await fetch(`${clean(apiUrl)}/api/app/update/${path}`, {
    method,
  });
  if (!response.ok) {
    throw new Error(await detailOf(response, fallback));
  }
  return localize(await response.json());
}

export const getUpdateDownload = (apiUrl: string) =>
  updateRequest(apiUrl, "GET", "download", t("Không đọc được tiến độ tải."));

export const startUpdateDownload = (apiUrl: string) =>
  updateRequest(apiUrl, "POST", "download", t("Không tải được bản mới."));

export const cancelUpdateDownload = (apiUrl: string) =>
  updateRequest(apiUrl, "DELETE", "download", t("Không huỷ được."));

export const installUpdate = (apiUrl: string) =>
  updateRequest(apiUrl, "POST", "install", t("Không cài được bản mới."));

// ---- Khoi dong lai ung dung (cai dat chi ap dung luc mo app) ----

export async function fetchRestartSupport(apiUrl: string): Promise<boolean> {
  const response = await fetch(`${clean(apiUrl)}/api/app/restart`);
  if (!response.ok) {
    return false;
  }
  const body = localize(await response.json());
  return body.supported === true;
}

export async function restartApp(apiUrl: string): Promise<void> {
  const response = await fetch(`${clean(apiUrl)}/api/app/restart`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không khởi động lại được ứng dụng."))
    );
  }
}

export interface TermsInfo {
  accepted: boolean;
  text: string;
  version: string;
}

export async function fetchTerms(apiUrl: string): Promise<TermsInfo> {
  const response = await fetch(`${clean(apiUrl)}/api/terms?lang=${uiLanguage}`);
  if (!response.ok) {
    throw new Error(t("Không đọc được điều khoản sử dụng."));
  }
  return localize(await response.json());
}

export async function acceptTerms(apiUrl: string): Promise<void> {
  const response = await fetch(`${clean(apiUrl)}/api/terms/accept`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error(t("Không lưu được lựa chọn đồng ý. Thử lại."));
  }
}

// ---------------------------------------------------------------------------
// Sửa từng câu trong "Bản đã tạo" (apps/web_stream.py, apps/history_store.py)
// ---------------------------------------------------------------------------
export interface HistorySegment {
  /** Còn giữ bản trước lần thay gần nhất. */
  can_undo?: boolean;
  end: number;
  index: number;
  start: number;
  text: string;
}

export interface HistorySegments {
  /** Đọc lại cùng một chữ có ra cách đọc khác không (Kokoro: không). */
  can_vary: boolean;
  model: string | null;
  /** Mô hình đang chạy đúng là mô hình đã tạo bài: mới đọc lại câu được. */
  same_model: boolean;
  segments: HistorySegment[];
}

export interface SegmentPreview {
  audio_url: string;
  duration: number;
  preview_id: string;
  text: string;
}

export async function fetchHistorySegments(
  apiUrl: string,
  entryId: string
): Promise<HistorySegments> {
  const response = await fetch(
    `${clean(apiUrl)}/api/history/${encodeURIComponent(entryId)}/segments`,
    { cache: "no-store" }
  );
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không đọc được các câu của bản này."))
    );
  }
  return localize(await response.json());
}

export async function previewHistorySegment(
  apiUrl: string,
  entryId: string,
  index: number,
  text?: string
): Promise<SegmentPreview> {
  const response = await fetch(
    `${clean(apiUrl)}/api/history/${encodeURIComponent(entryId)}/segments/${index}/preview`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: text ?? null }),
    }
  );
  if (!response.ok) {
    throw new Error(await detailOf(response, t("Không đọc lại được câu này.")));
  }
  return localize(await response.json());
}

export async function undoHistorySegment(
  apiUrl: string,
  entryId: string,
  index: number
): Promise<HistoryApiEntry> {
  const response = await fetch(
    `${clean(apiUrl)}/api/history/${encodeURIComponent(entryId)}/segments/${index}/undo`,
    { method: "POST" }
  );
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không hoàn tác được câu này."))
    );
  }
  return localize(await response.json()).entry;
}

export async function applyHistorySegment(
  apiUrl: string,
  entryId: string,
  index: number,
  previewId: string,
  text: string
): Promise<HistoryApiEntry> {
  const response = await fetch(
    `${clean(apiUrl)}/api/history/${encodeURIComponent(entryId)}/segments/${index}/apply`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preview_id: previewId, text }),
    }
  );
  if (!response.ok) {
    throw new Error(
      await detailOf(response, t("Không ghép được câu mới vào bài."))
    );
  }
  return localize(await response.json()).entry;
}
