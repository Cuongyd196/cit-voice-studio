import { X } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { t } from "@/i18n";

const FOCUSABLE =
  "button:not(:disabled), input:not(:disabled), select:not(:disabled)";

/** Hộp thoại của menu Tạo Video. Gắn vào body: vùng nội dung là một container nên
 *  position: fixed bên trong nó không phủ được cả cửa sổ. */
export const VideoDialog: React.FC<{
  children: React.ReactNode;
  /** Không truyền thì không đóng được (đang xuất video). */
  onClose?: () => void;
  title: string;
  /** Hộp thoại rộng, cho nội dung chia hai cột. */
  wide?: boolean;
}> = ({ children, onClose, title, wide }) => {
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement;
    boxRef.current?.focus();
    return () => {
      if (previous instanceof HTMLElement) {
        previous.focus();
      }
    };
  }, []);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      onClose?.();
      return;
    }
    if (event.key !== "Tab") {
      return;
    }
    const items = [
      ...(boxRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []),
    ].filter((item) => item.offsetParent !== null);
    const edge = event.shiftKey ? items[0] : items[items.length - 1];
    if (
      document.activeElement === edge ||
      document.activeElement === boxRef.current
    ) {
      event.preventDefault();
      (event.shiftKey ? items[items.length - 1] : items[0])?.focus();
    }
  };

  return createPortal(
    <div className="settings-overlay video-overlay fixed inset-0 z-50">
      <div
        aria-label={title}
        aria-modal="true"
        className="video-dialog"
        data-wide={wide || undefined}
        onKeyDown={handleKeyDown}
        ref={boxRef}
        role="dialog"
        tabIndex={-1}
      >
        <header>
          <h2>{title}</h2>
          {onClose && (
            <button
              aria-label={t("Đóng")}
              className="video-icon"
              onClick={onClose}
              type="button"
            >
              <X size={18} />
            </button>
          )}
        </header>
        {children}
      </div>
    </div>,
    document.body
  );
};
