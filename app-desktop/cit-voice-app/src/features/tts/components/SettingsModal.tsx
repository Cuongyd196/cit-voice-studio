import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Cpu,
  ExternalLink,
  FolderOpen,
  Languages,
  Layers,
  Mic,
  Plug,
  RefreshCw,
  Server,
  Settings2,
  Wifi,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { t, uiLanguage, uiLocale } from "@/i18n";
import type { AppUpdateInfo } from "../api";
import { checkServerHealth, fetchServerPort, saveServerPort } from "../api";
import type { AppSettings, VoiceOption } from "../types";
import { UpdateCheckToggle } from "./AppUpdate";
import { DefaultVoicePicker } from "./DefaultVoicePicker";
import { GpuMemoryPanel } from "./GpuMemoryPanel";
import { LanguagePicker } from "./LanguagePicker";
import { ModelManager } from "./ModelManager";
import { RemoteAccessPanel } from "./RemoteAccessPanel";
import { RestartNotice, useAppRestart } from "./RestartNotice";
import { SaveSettingsPanel } from "./SaveSettingsPanel";

const TRAILING_SLASH = /\/$/;

/** Giao diện do chính máy chủ phục vụ (app desktop, trình duyệt mở cổng 8001) thì
 *  luôn gọi đúng máy chủ đó - ô địa chỉ chỉ cần cho Vite dev hoặc khi đã
 *  trỏ sang máy chủ khác. */
function needsServiceUrl(current: string): boolean {
  const { origin, protocol } = window.location;
  return (
    import.meta.env.DEV ||
    !protocol.startsWith("http") ||
    current.replace(TRAILING_SLASH, "") !== origin
  );
}

const MARKDOWN_DOC =
  uiLanguage === "vi" ? "/cit-voice-studio.md" : "/cit-voice-studio.en.md";

// Chỉ liệt kê API công khai, khớp với /openapi.json và cit-voice-studio.md.
// Khi thêm đường dẫn API công khai, cập nhật danh sách này.
const API_ENDPOINTS = [
  {
    method: "GET",
    path: "/health",
    desc: t("Trạng thái máy chủ, tên mô hình"),
  },
  { method: "GET", path: "/voices", desc: t("Danh sách giọng đọc") },
  { method: "POST", path: "/stream", desc: t("Đọc theo thời gian thực (PCM)") },
  {
    method: "POST",
    path: "/api/tts/generate",
    desc: t("Văn bản thành WAV/MP3"),
  },
  {
    method: "POST",
    path: "/api/tts/generate-with-subtitles",
    desc: t("Audio kèm phụ đề .srt"),
  },
  {
    method: "POST",
    path: "/api/tts/conversation",
    desc: t("Hội thoại nhiều người nói"),
  },
  {
    method: "GET",
    path: MARKDOWN_DOC,
    desc: t("Tài liệu Markdown cho AI Agent"),
  },
] as const;

const SETTINGS_SECTIONS = [
  {
    id: "models",
    label: t("Mô hình AI"),
    icon: Layers,
    description: t("Chọn mô hình phù hợp với máy và nhu cầu đọc của bạn."),
  },
  {
    id: "language",
    label: t("Ngôn ngữ"),
    icon: Languages,
    description: t("Ngôn ngữ hiển thị của ứng dụng."),
  },
  {
    id: "voice",
    label: t("Giọng đọc"),
    icon: Mic,
    description: t("Giọng đọc được chọn sẵn khi mở ứng dụng."),
  },
  {
    id: "files",
    label: t("Lưu file"),
    icon: FolderOpen,
    description: t("Thư mục lưu audio, phụ đề và việc mở file sau khi lưu."),
  },
  {
    id: "connection",
    label: t("Kết nối"),
    icon: Server,
    description: t("Cổng máy chủ của ứng dụng."),
  },
  {
    id: "network",
    label: t("Mạng LAN"),
    icon: Wifi,
    description: t("Quản lý quyền gọi API từ các máy trong cùng mạng."),
  },
  {
    id: "updates",
    label: t("Cập nhật & thông tin"),
    icon: RefreshCw,
    description: t("Tuỳ chọn kiểm tra phiên bản mới và thông tin âm thanh."),
  },
  {
    id: "api",
    label: t("Tích hợp API"),
    icon: Plug,
    description: t(
      "Kết nối CIT Voice Studio với ứng dụng và quy trình của bạn."
    ),
  },
] as const;
type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["id"];
const FOCUSABLE =
  'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]';

function handleDialogKey(
  event: KeyboardEvent,
  dialog: HTMLElement,
  onClose: () => void
) {
  if (event.key === "Escape") {
    event.stopPropagation();
    onClose();
    return;
  }
  if (event.key !== "Tab") {
    return;
  }
  const elements = Array.from(
    dialog.querySelectorAll<HTMLElement>(FOCUSABLE)
  ).filter((element) => element.getClientRects().length > 0);
  const first = elements[0];
  const last = elements.pop();
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first?.focus();
  }
}

interface SettingsModalProps {
  initialSection?: "models";
  isOpen: boolean;
  onClose: () => void;
  onModelSwitched?: (modelName: string) => void;
  onSaveSettings: (settings: AppSettings) => void;
  /** Kết quả kiểm tra phiên bản sau khi bật tự kiểm tra cập nhật. */
  onUpdateChecked?: (info: AppUpdateInfo) => void;
  settings: AppSettings;
  voices: VoiceOption[];
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialSection,
  onClose,
  settings,
  onSaveSettings,
  onModelSwitched,
  onUpdateChecked,
  voices,
}) => {
  const titleId = useId();
  const urlId = useId();
  const portId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [section, setSection] = useState<SettingsSection>("models");
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    setSection(initialSection ?? "models");
    const previous = document.activeElement;
    closeRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) {
        previous.focus();
      }
    };
  }, [isOpen, initialSection]);
  useEffect(() => {
    if (section && isOpen) {
      contentRef.current?.scrollTo({ top: 0 });
    }
  }, [section, isOpen]);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!(isOpen && dialog)) {
      return;
    }
    const handleKey = (event: KeyboardEvent) =>
      handleDialogKey(event, dialog, onClose);
    dialog.addEventListener("keydown", handleKey);
    return () => dialog.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);
  const [apiUrl, setApiUrl] = useState(settings.apiUrl);
  useEffect(() => {
    if (isOpen) {
      setApiUrl(settings.apiUrl);
      setTestStatus("idle");
      setTestMessage("");
    }
  }, [isOpen, settings.apiUrl]);
  const [testStatus, setTestStatus] = useState<
    "idle" | "testing" | "success" | "error"
  >("idle");
  const [testMessage, setTestMessage] = useState("");
  const [copiedExample, setCopiedExample] = useState(false);
  const [serverPort, setServerPort] = useState("8001");
  const [activePort, setActivePort] = useState<number | null>(null);
  const [portMessage, setPortMessage] = useState("");
  const [portReady, setPortReady] = useState(false);
  const [portSaving, setPortSaving] = useState(false);
  // Cổng đã lưu khác cổng đang chạy thì cần thông báo khởi động lại.
  const [pendingPort, setPendingPort] = useState<number | null>(null);
  const appRestart = useAppRestart(settings.apiUrl);
  // Tăng khi đổi mô hình: GpuMemoryPanel mount lại để đọc trạng thái GPU mới.
  const [modelVersion, setModelVersion] = useState(0);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const controller = new AbortController();
    setPortReady(false);
    setPortMessage(t("Đang đọc cấu hình cổng server..."));
    fetchServerPort(settings.apiUrl, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          return;
        }
        setServerPort(String(result.port));
        setActivePort(result.active_port);
        setPortReady(true);
        setPendingPort(result.port === result.active_port ? null : result.port);
        setPortMessage("");
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPortMessage(
            t(
              "Không đọc được cấu hình cổng. Hãy kết nối tới server và mở lại Cài đặt."
            )
          );
        }
      });
    return () => controller.abort();
  }, [isOpen, settings.apiUrl]);

  const handleSavePort = async (andRestart = false) => {
    const port = Number(serverPort);
    if (
      !(/^\d+$/.test(serverPort) && Number.isInteger(port)) ||
      port < 1 ||
      port > 65_535
    ) {
      setPortMessage(t("Nhập số cổng từ 1 đến 65535."));
      return;
    }
    setPortSaving(true);
    setPortMessage(t("Đang lưu cổng server..."));
    try {
      const result = await saveServerPort(settings.apiUrl, port);
      setActivePort(result.active_port);
      if (result.port === result.active_port) {
        setPendingPort(null);
        setPortMessage(
          t(
            "✓ Đã lưu. Cổng {0} đang chạy sẵn, không cần khởi động lại.",
            result.port
          )
        );
        return;
      }
      setPendingPort(result.port);
      setPortMessage("");
      if (andRestart) {
        await appRestart.restart();
      }
    } catch {
      setPortMessage(
        t("Không lưu được cổng server. Kiểm tra kết nối và thử lại.")
      );
    } finally {
      setPortSaving(false);
    }
  };

  // Ví dụ Python dùng được trên Windows; tránh cú pháp xuống dòng riêng của Unix.
  const apiExample = t(
    'import json, urllib.request\n\nbody = json.dumps({\n    "text": "Xin chào từ ứng dụng khác",\n    "voice_id": "Minh Đức",\n    "speed": 1.0,\n}).encode()\n\nreq = urllib.request.Request(\n    "{0}/api/tts/generate",\n    data=body,\n    headers={"Content-Type": "application/json"},\n    # Gọi từ máy khác: đổi 127.0.0.1 thành IP máy này và thêm\n    # "X-API-Key": "<khoá trong Cài đặt>" vào headers.\n)\nwith urllib.request.urlopen(req) as r:\n    open("giong-noi.wav", "wb").write(r.read())',
    apiUrl.replace(/\/$/, "")
  );

  const handleCopyExample = () => {
    navigator.clipboard.writeText(apiExample);
    setCopiedExample(true);
    setTimeout(() => setCopiedExample(false), 2000);
  };

  if (!isOpen) {
    return null;
  }

  const handleTestConnection = async () => {
    setTestStatus("testing");
    setTestMessage(t("Đang kiểm tra kết nối..."));
    try {
      const res = await checkServerHealth(apiUrl.trim());
      if (res.status === "loading") {
        setTestStatus("success");
        setTestMessage(
          t(
            "Đã kết nối tới dịch vụ. {0}",
            res.message || t("Mô hình đang nạp, vui lòng chờ.")
          )
        );
        return;
      }
      if (res.status === "error") {
        setTestStatus("error");
        setTestMessage(
          t(
            "Đã kết nối tới dịch vụ, nhưng mô hình gặp lỗi: {0}",
            res.message || t("Không nạp được mô hình.")
          )
        );
        return;
      }
      if (res.status !== "ok") {
        throw new Error(t("Máy chủ trả về trạng thái không hợp lệ."));
      }
      setTestStatus("success");
      setTestMessage(
        t(
          "Kết nối thành công! Server: {0} (Tần số: {1} kHz)",
          res.engine,
          res.sample_rate / 1000
        )
      );
    } catch (e) {
      setTestStatus("error");
      setTestMessage(
        t("Lỗi kết nối: {0}", e instanceof Error ? e.message : String(e))
      );
    }
  };

  // Mỗi mục tự lưu tại chỗ; địa chỉ dịch vụ có nút Lưu riêng như cổng.
  const handleSaveUrl = () => {
    // Lưu xong nút tự mờ (địa chỉ đã khớp cấu hình) - đủ báo đã lưu.
    onSaveSettings({ ...settings, apiUrl: apiUrl.trim() });
  };

  const currentSection =
    SETTINGS_SECTIONS.find((item) => item.id === section) ??
    SETTINGS_SECTIONS[0];

  const apiBase = apiUrl.replace(TRAILING_SLASH, "");
  const showServiceUrl = needsServiceUrl(settings.apiUrl);

  return (
    <div
      aria-labelledby={titleId}
      aria-modal="true"
      className="settings-overlay fixed inset-0 z-[60]"
      ref={dialogRef}
      role="dialog"
    >
      <div className="settings-dialog">
        <header className="settings-header">
          <div className="flex items-center gap-3">
            <span className="settings-header-icon">
              <Settings2 size={22} />
            </span>
            <div>
              <h2 id={titleId}>{t("Cài đặt")}</h2>
              <p>{t("CIT Voice Studio · Tuỳ chỉnh không gian làm việc")}</p>
            </div>
          </div>
          <button
            aria-label={t("Đóng cài đặt")}
            className="studio-icon-button"
            onClick={onClose}
            ref={closeRef}
            type="button"
          >
            <X size={20} />
          </button>
        </header>
        <div className="settings-body">
          <nav aria-label={t("Danh mục cài đặt")} className="settings-nav">
            <span className="settings-nav-label">
              {t("Tuỳ chỉnh ứng dụng")}
            </span>
            {SETTINGS_SECTIONS.map((item) => (
              <button
                aria-current={section === item.id ? "page" : undefined}
                key={item.id}
                onClick={() => setSection(item.id)}
                type="button"
              >
                <item.icon aria-hidden="true" size={18} />
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
          <div className="settings-content" ref={contentRef}>
            <div className="settings-section-title">
              <h3>{currentSection.label}</h3>
              <p>{currentSection.description}</p>
            </div>
            <div className="settings-section" hidden={section !== "models"}>
              <ModelManager
                apiUrl={apiUrl}
                embedded
                enabled={isOpen}
                initialExpanded
                onModelSwitched={(modelName) => {
                  setModelVersion((v) => v + 1);
                  onModelSwitched?.(modelName);
                }}
              />
              <GpuMemoryPanel
                apiUrl={apiUrl}
                enabled={isOpen}
                key={modelVersion}
              />
            </div>
            <div className="settings-section" hidden={section !== "language"}>
              <div className="settings-card">
                <LanguagePicker apiUrl={settings.apiUrl} />
              </div>
            </div>
            <div className="settings-section" hidden={section !== "voice"}>
              <div className="settings-card">
                <DefaultVoicePicker
                  active={isOpen && section === "voice"}
                  onChange={(defaultVoiceId) =>
                    onSaveSettings({ ...settings, defaultVoiceId })
                  }
                  value={settings.defaultVoiceId ?? ""}
                  voices={voices}
                />
              </div>
            </div>
            <div className="settings-section" hidden={section !== "connection"}>
              {/* Địa chỉ dịch vụ: app desktop luôn nối máy chủ của chính nó (và xoá
                  localStorage mỗi lần mở), nên chỉ hiện khi giao diện chạy ở nơi khác. */}
              {showServiceUrl && (
                <div className="settings-card space-y-3">
                  <label className="settings-card-title" htmlFor={urlId}>
                    {t("Địa chỉ dịch vụ giọng nói")}
                  </label>
                  <p className="settings-help">
                    {t("Giữ địa chỉ mặc định nếu dịch vụ chạy trên máy này.")}
                  </p>
                  <div className="settings-field-row">
                    <input
                      className="min-w-0 flex-1 rounded-xl border border-border bg-secondary/50 px-3 py-2 font-mono text-xs outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
                      id={urlId}
                      onChange={(e) => {
                        setApiUrl(e.target.value);
                        setTestStatus("idle");
                      }}
                      placeholder="http://127.0.0.1:8001"
                      type="text"
                      value={apiUrl}
                    />
                    <button
                      className="flex items-center gap-1 rounded-xl border border-border bg-secondary px-3 py-2 font-medium transition-all hover:bg-secondary/80"
                      disabled={testStatus === "testing"}
                      onClick={handleTestConnection}
                      type="button"
                    >
                      {testStatus === "testing" ? (
                        <>
                          <RefreshCw className="h-3.5 w-3.5 animate-spin text-amber-500" />
                          <span>{t("Đang kiểm tra...")}</span>
                        </>
                      ) : (
                        <span>{t("Kiểm tra")}</span>
                      )}
                    </button>
                    <button
                      className="studio-primary rounded-xl px-3 py-2 disabled:opacity-50"
                      disabled={apiUrl.trim() === settings.apiUrl}
                      onClick={handleSaveUrl}
                      type="button"
                    >
                      {t("Lưu")}
                    </button>
                  </div>
                  {testStatus !== "idle" && (
                    <div
                      aria-live="polite"
                      className={`mt-2 flex items-start gap-2 rounded-xl border p-2.5 text-[12px] ${
                        testStatus === "success"
                          ? "border-brand-500/30 bg-brand-500/10 text-brand-600 dark:text-brand-400"
                          : testStatus === "error"
                            ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                            : "bg-muted text-muted-foreground"
                      }`}
                      role="status"
                    >
                      {testStatus === "success" ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{testMessage}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="settings-card space-y-3">
                <label className="settings-card-title" htmlFor={portId}>
                  {t("Cổng khi khởi động ứng dụng")}
                </label>
                <p className="settings-help">
                  {t("Mặc định 8001")}
                  {activePort === null
                    ? ""
                    : t(" · Đang chạy: {0}", activePort)}
                  {t(". Nếu cổng bận, app chọn cổng trống tiếp theo.")}
                </p>
                <div className="settings-field-row">
                  <input
                    className="min-w-0 flex-1 rounded-xl border border-border bg-secondary/50 px-3 py-2"
                    disabled={!portReady || portSaving}
                    id={portId}
                    max={65_535}
                    min={1}
                    onChange={(event) => setServerPort(event.target.value)}
                    step={1}
                    type="number"
                    value={serverPort}
                  />
                  <button
                    className="rounded-xl border border-border px-3 py-2 disabled:opacity-50"
                    disabled={!portReady || portSaving}
                    onClick={() => setServerPort("8001")}
                    type="button"
                  >
                    {t("Mặc định 8001")}
                  </button>
                  <button
                    className="studio-primary rounded-xl bg-brand-600 px-3 py-2 text-white disabled:opacity-50"
                    disabled={!portReady || portSaving}
                    onClick={() => handleSavePort()}
                    type="button"
                  >
                    {portSaving ? t("Đang lưu...") : t("Lưu cổng")}
                  </button>
                </div>
                {appRestart.supported && (
                  <button
                    className="w-full rounded-xl border border-brand-600/60 px-3 py-2 font-semibold text-brand-700 hover:bg-brand-500/10 disabled:opacity-50 dark:text-brand-300"
                    disabled={!portReady || portSaving || appRestart.restarting}
                    onClick={() => handleSavePort(true)}
                    type="button"
                  >
                    {t("Lưu & khởi động lại")}
                  </button>
                )}
                {appRestart.restarting ? (
                  <p
                    aria-live="polite"
                    className="font-medium text-amber-700 dark:text-amber-300"
                    role="status"
                  >
                    {t(
                      "Đang khởi động lại… cửa sổ sẽ đóng rồi tự mở lại sau vài giây."
                    )}
                  </p>
                ) : pendingPort === null ? null : (
                  <RestartNotice
                    apiUrl={settings.apiUrl}
                    message={t("Đã lưu cổng {0}.", pendingPort)}
                  />
                )}
                {appRestart.error && (
                  <p className="text-rose-600 dark:text-rose-400" role="alert">
                    {appRestart.error}
                  </p>
                )}
                {portMessage && (
                  <p
                    aria-live="polite"
                    className="text-muted-foreground"
                    role="status"
                  >
                    {portMessage}
                  </p>
                )}
              </div>
            </div>
            <div className="settings-section" hidden={section !== "network"}>
              <RemoteAccessPanel apiUrl={settings.apiUrl} isOpen={isOpen} />
            </div>
            <div className="settings-section" hidden={section !== "files"}>
              <SaveSettingsPanel isOpen={isOpen} />
            </div>
            <div className="settings-section" hidden={section !== "updates"}>
              <UpdateCheckToggle
                apiUrl={settings.apiUrl}
                isOpen={isOpen}
                onChecked={onUpdateChecked}
              />

              {/* Thông tin tính năng âm thanh. */}
              <div className="settings-card space-y-3">
                <h4 className="settings-card-title">
                  <Cpu size={16} />
                  {t("Thông tin âm thanh")}
                </h4>
                <dl className="settings-facts">
                  <div>
                    <dt>{t("Tần số mẫu")}</dt>
                    <dd>{settings.sampleRate.toLocaleString(uiLocale)} Hz</dd>
                  </div>
                  <div>
                    <dt>{t("Nhân bản giọng")}</dt>
                    <dd>{t("Đọc câu đồng ý qua micro")}</dd>
                  </div>
                  <div>
                    <dt>{t("Hội thoại")}</dt>
                    <dd>{t("Nhiều người nói")}</dd>
                  </div>
                  <div>
                    <dt>{t("Định dạng xuất")}</dt>
                    <dd>WAV, MP3</dd>
                  </div>
                </dl>
              </div>
            </div>
            <div className="settings-section" hidden={section !== "api"}>
              {/* Tài liệu đặt đầu mục: người tích hợp cần nó trước tiên. */}
              <div className="settings-card settings-docs">
                <div className="settings-docs-text">
                  <h4 className="settings-card-title">
                    <BookOpen size={16} />
                    {t("Tài liệu API")}
                  </h4>
                  <p className="settings-help">
                    {t(
                      "Mô tả đầy đủ tham số và thử gọi trực tiếp trên trình duyệt."
                    )}
                  </p>
                </div>
                <div className="settings-docs-actions">
                  <a
                    className="settings-docs-primary"
                    href={`${apiBase}/docs?lang=${uiLanguage}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    {t("Mở tài liệu (Swagger)")}
                    <ExternalLink size={14} />
                  </a>
                  <a
                    className="settings-docs-secondary"
                    href={`${apiBase}${MARKDOWN_DOC}`}
                    rel="noreferrer"
                    target="_blank"
                    title={t(
                      "Tài liệu Markdown để đưa cho AI Agent (ChatGPT, Claude…)"
                    )}
                  >
                    {t("Bản cho AI Agent (.md)")}
                    <ExternalLink size={14} />
                  </a>
                </div>
              </div>
              <div className="settings-card">
                <div className="space-y-4">
                  <p className="settings-help">
                    {t(
                      "Khi ứng dụng đang chạy, nó mở sẵn một máy chủ API. Phần mềm khác"
                    )}{" "}
                    <strong className="text-foreground">
                      {t("trên cùng máy này")}
                    </strong>{" "}
                    {t(
                      "có thể gọi vào để tạo giọng nói, không cần khoá. Máy khác trong mạng LAN: bật"
                    )}{" "}
                    <strong className="text-foreground">
                      {t("Cho máy khác truy cập API")}
                    </strong>{" "}
                    {t("trong mục Mạng LAN, đổi")}{" "}
                    <code className="font-mono">127.0.0.1</code>{" "}
                    {t("thành IP máy này và gửi kèm header")}{" "}
                    <code className="font-mono">X-API-Key</code>.
                  </p>

                  <div className="settings-api-table">
                    <table className="w-full">
                      <thead>
                        <tr>
                          <th scope="col">{t("Phương thức")}</th>
                          <th scope="col">{t("Đường dẫn")}</th>
                          <th scope="col">{t("Chức năng")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {API_ENDPOINTS.map((e) => (
                          <tr key={e.path + e.method}>
                            <td>
                              <span
                                className="settings-method"
                                data-method={e.method}
                              >
                                {e.method}
                              </span>
                            </td>
                            <td className="font-mono">{e.path}</td>
                            <td>{e.desc}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <h4 className="settings-card-title">
                        {t("Ví dụ tạo giọng nói")}
                      </h4>
                      <button
                        className="flex items-center gap-1 rounded-md border border-border/60 bg-secondary px-2 py-1 font-medium transition-colors hover:bg-secondary/80"
                        onClick={handleCopyExample}
                        type="button"
                      >
                        {copiedExample ? (
                          <>
                            <CheckCircle2 className="h-3 w-3 text-brand-500" />
                            <span className="text-brand-500">
                              {t("Đã chép")}
                            </span>
                          </>
                        ) : (
                          <span>{t("Sao chép")}</span>
                        )}
                      </button>
                    </div>
                    <pre className="select-all overflow-x-auto rounded-lg bg-zinc-950 p-3 font-mono text-[12.5px] text-zinc-200 leading-relaxed">
                      {apiExample}
                    </pre>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* Mọi thay đổi đã lưu tại chỗ, chân hộp thoại chỉ còn nút Đóng. */}
        <div className="settings-footer">
          <button
            className="ml-auto rounded-xl border border-border px-4 py-1.5 text-muted-foreground transition-all hover:bg-secondary hover:text-foreground"
            onClick={onClose}
            type="button"
          >
            {t("Đóng")}
          </button>
        </div>
      </div>
    </div>
  );
};
