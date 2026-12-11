import { Button } from "@/components/ui/button";
import {
  ErrorActions,
  ErrorDescription,
  ErrorHeader,
  ErrorView,
} from "@/features/errors/error-base";
import { t } from "@/i18n";

export default function AppErrorPage() {
  return (
    <ErrorView>
      <ErrorHeader>{t("Giao diện gặp lỗi")}</ErrorHeader>
      <ErrorDescription>
        {t("Tải lại để tiếp tục. Lịch sử và giọng đã lưu không bị mất.")}
      </ErrorDescription>
      <ErrorActions>
        <Button onClick={() => window.location.reload()} size="lg">
          {t("Tải lại")}
        </Button>
      </ErrorActions>
    </ErrorView>
  );
}
