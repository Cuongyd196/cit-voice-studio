import { ExternalLink, FileArchive, FolderOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { t, tServer } from "@/i18n";
import { desktopApi } from "../desktop-files";

/** Thư mục Google Drive chứa các gói do scripts/make_offline_packs.py tạo. */
const PACKS_URL =
  "https://drive.google.com/drive/folders/1GG0JPfWy8E3gc84YRuC_f-wFn4FlIO_6";

interface OfflinePackPanelProps {
  disabled: boolean;
  onPick: (path: string) => void;
}

/** Cài mô hình hoặc bộ hỗ trợ GPU từ gói đã tải sẵn, cho máy mạng chậm. Cần hộp thoại chọn file
 *  của app desktop (trình duyệt không cho biết đường dẫn), nên ẩn khi chạy trên web. */
export function OfflinePackPanel({ disabled, onPick }: OfflinePackPanelProps) {
  const [isDesktop, setIsDesktop] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    desktopApi().then((api) => {
      if (active) {
        setIsDesktop(api !== null);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const pick = async (folder: boolean) => {
    setError(null);
    const api = await desktopApi();
    const res = await api?.choose_offline_pack(folder);
    if (res?.success && res.path) {
      onPick(res.path);
    } else if (res?.error) {
      setError(tServer(res.error));
    }
  };

  if (!isDesktop) {
    return null;
  }
  return (
    <details className="offline-pack">
      <summary>{t("Mạng chậm? Cài từ file đã tải sẵn")}</summary>
      <p>
        {t(
          "Dùng cho gói mô hình và gói hỗ trợ GPU của CIT Voice Studio. Chọn file zip, không cần giải nén, hoặc thư mục chứa nhiều gói để cài một lần. Bước này không cần mạng."
        )}
      </p>
      <p>
        {t(
          "Máy có card NVIDIA cần hai gói: gói hỗ trợ GPU (tên có chữ gpu-cu128) và gói mô hình GPU."
        )}
      </p>
      <div>
        <a
          className="model-operation-button"
          href={PACKS_URL}
          rel="noreferrer"
          target="_blank"
        >
          <ExternalLink aria-hidden="true" size={14} /> {t("Tải gói")}
        </a>
        <button
          className="model-operation-button"
          disabled={disabled}
          onClick={() => pick(false)}
          type="button"
        >
          <FileArchive aria-hidden="true" size={14} /> {t("Chọn file zip")}
        </button>
        <button
          className="model-operation-button"
          disabled={disabled}
          onClick={() => pick(true)}
          type="button"
        >
          <FolderOpen aria-hidden="true" size={14} /> {t("Chọn thư mục")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
