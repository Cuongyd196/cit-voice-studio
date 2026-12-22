import { FileArchive, FolderOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { t, tServer } from "@/i18n";
import { desktopApi } from "../desktop-files";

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
    <section className="offline-pack">
      <strong>{t("Mạng chậm? Cài từ file đã tải sẵn")}</strong>
      <p>
        {t(
          "Dùng cho gói mô hình và gói hỗ trợ GPU của CIT Voice Studio. Chọn file zip, không cần giải nén, hoặc thư mục chứa nhiều gói để cài một lần. Bước này không cần mạng."
        )}
      </p>
      <div>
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
    </section>
  );
}
