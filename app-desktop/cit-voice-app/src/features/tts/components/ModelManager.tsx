import {
  AlertTriangle,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Layers,
  RefreshCw,
  Star,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { t } from "@/i18n";
import { useModelDownload } from "../hooks/useModelDownload";
import {
  bestVariant,
  buildCards,
  type FamilyCard,
  type FamilyVariant,
  type ModelFilter,
  matchesFilter,
  shownVariant,
} from "../model-families";
import type { LanguagePack, ModelOption } from "../types";
import { InfoTip } from "./InfoTip";
import { ModelOperationStatus } from "./model-operation-status";
import { OfflinePackPanel } from "./OfflinePackPanel";

interface ModelManagerProps {
  apiUrl: string;
  embedded?: boolean;
  enabled: boolean;
  initialExpanded?: boolean;
  onModelSwitched?: (modelName: string) => void;
}

function docGon(n: number): string {
  if (!n) {
    return "";
  }
  return n < 1024 ** 3
    ? `${Math.round(n / 1024 ** 2)} MB`
    : `${(n / 1024 ** 3).toFixed(1)} GB`;
}

const TEN_CO_NGOAC = /\((.*)\)\s*$/;
const NGAN_NHAN = /\s+[·-]\s+/;

/** "Bambu Breeze (GPU NVIDIA · fp16 · 24 kHz - by Biubiu82)" -> các thông số trong ngoặc. */
function thongSo(name: string): string[] {
  return name.match(TEN_CO_NGOAC)?.[1].split(NGAN_NHAN).filter(Boolean) ?? [];
}

const FILTERS: { id: ModelFilter; label: string }[] = [
  { id: "all", label: t("Tất cả") },
  { id: "cloning", label: t("Nhân bản giọng") },
  { id: "downloaded", label: t("Đã tải") },
];

const GROUPS = [
  { id: "vi", label: t("Tiếng Việt") },
  { id: "foreign", label: t("Tiếng nước ngoài") },
] as const;

/** Thiếu thư viện (GPU hoặc bộ tách âm của Kokoro): bấm sẽ đi đường tải, server
 * bỏ qua file đã có trong cache và chỉ cài phần còn thiếu. */
function canCai(m: ModelOption): boolean {
  return Boolean(m.needs_gpu_setup || m.needs_addon_setup);
}

type Pending = "downloading" | "applying";

interface PackListProps {
  disabled: boolean;
  model: ModelOption;
  onAddPack: (m: ModelOption, pack: LanguagePack) => void;
}

interface FamilyRowProps extends Omit<PackListProps, "model"> {
  card: FamilyCard;
  current: string | null;
  onAction: (m: ModelOption) => void;
  onPick: (card: FamilyCard, modelId: string) => void;
  pending?: Pending;
  recommended: boolean;
  shown: FamilyVariant;
}

/** Gói ngôn ngữ tải thêm (Kokoro: Nhật, Trung) - chỉ hiện khi mô hình đã sẵn sàng. */
function PackList({ model, disabled, onAddPack }: PackListProps) {
  if (!(model.packs?.length && model.downloaded) || model.needs_addon_setup) {
    return null;
  }
  return (
    <div className="model-card-packs">
      <span>{t("Thêm ngôn ngữ:")}</span>
      {model.packs.map((p) =>
        p.installed ? (
          <span className="model-tag" data-highlight="brand" key={p.code}>
            {p.name} {t("· Đã cài")}
          </span>
        ) : (
          <button
            className="model-pack-button"
            disabled={disabled}
            key={p.code}
            onClick={() => onAddPack(model, p)}
            type="button"
          >
            <Download size={12} />
            <span>
              {p.name} (~{docGon(p.approx_bytes)})
            </span>
          </button>
        )
      )}
    </div>
  );
}

function nhanNut(model: ModelOption, pending?: Pending): string {
  if (pending === "applying") {
    return t("Đang áp dụng…");
  }
  if (pending) {
    return t("Đang tải…");
  }
  if (model.needs_gpu_setup) {
    return t("Cài hỗ trợ GPU");
  }
  if (!model.downloaded) {
    return t("Tải về · {0}", docGon(model.approx_bytes ?? 0));
  }
  return model.needs_addon_setup ? t("Cài bộ tách âm") : t("Áp dụng");
}

interface ActionButtonProps {
  disabled: boolean;
  model: ModelOption;
  onAction: (m: ModelOption) => void;
  pending?: Pending;
}

function ActionButton({
  model,
  disabled,
  onAction,
  pending,
}: ActionButtonProps) {
  return (
    <button
      className="model-card-action"
      data-download={!model.downloaded || canCai(model) || undefined}
      disabled={disabled}
      onClick={() => onAction(model)}
      type="button"
    >
      {pending ? (
        <RefreshCw className="motion-safe:animate-spin" size={14} />
      ) : (
        !model.downloaded && <Download size={14} />
      )}
      <span>{nhanNut(model, pending)}</span>
    </button>
  );
}

function CurrentBadge() {
  return (
    <span className="model-card-current">
      <Check size={14} strokeWidth={3} />
      {t("Đang dùng")}
    </span>
  );
}

/** Chỉ hiện khi có điều cần biết trước khi bấm: máy không chạy được, hoặc phải
 * cài thêm. Đã tải hay chưa thì nút bên phải đã nói. */
function Notice({ model }: { model: ModelOption }) {
  const blocked = model.compatible === false;
  if (!(blocked || canCai(model))) {
    return null;
  }
  const Icon = blocked ? Ban : AlertTriangle;
  return (
    <p className="model-card-status" data-kind={blocked ? "blocked" : "setup"}>
      <Icon aria-hidden="true" size={14} />
      <span>
        {blocked && (model.unavailable_reason ?? t("Máy này không chạy được"))}
        {!blocked &&
          (model.needs_gpu_setup
            ? t(
                "Cài thêm thư viện GPU: tải khoảng 3,5 GB, cần ít nhất 12 GB trống."
              )
            : t("Cài thêm bộ tách âm (khoảng 22 MB, tải từ PyPI)."))}
      </span>
    </p>
  );
}

/** Các bản chạy của một mô hình. Bản máy không chạy được vẫn chọn được để đọc lý do. */
function VariantPicker({
  card,
  current,
  onPick,
  shown,
}: Pick<FamilyRowProps, "card" | "current" | "onPick" | "shown">) {
  const best = bestVariant(card);
  if (card.variants.length === 1) {
    return null;
  }
  return (
    <fieldset className="model-variants">
      <legend className="sr-only">{t("Bản chạy của {0}", card.name)}</legend>
      {card.variants.map((v) => (
        <label
          className="model-variant"
          data-blocked={v.model.compatible === false || undefined}
          key={v.model.id}
          title={v === best ? t("Bản hợp với máy này") : undefined}
        >
          <input
            checked={v === shown}
            className="sr-only"
            name={`model-variant-${card.id}`}
            onChange={() => onPick(card, v.model.id)}
            type="radio"
          />
          {v.model.id === current && (
            <Check aria-hidden="true" size={12} strokeWidth={3} />
          )}
          <span>{v.label}</span>
          {v === best && (
            <>
              <Star aria-hidden="true" fill="currentColor" size={11} />
              <span className="sr-only">{t("Bản hợp với máy này")}</span>
            </>
          )}
        </label>
      ))}
    </fieldset>
  );
}

function FamilyRow({
  card,
  current,
  disabled,
  onAction,
  onAddPack,
  onPick,
  pending,
  recommended,
  shown,
}: FamilyRowProps) {
  const { model } = shown;
  const dangDung = model.id === current;
  const blocked = card.variants.every((v) => v.model.compatible === false);
  return (
    <div
      className="model-card"
      data-active={
        card.variants.some((v) => v.model.id === current) || undefined
      }
      data-blocked={blocked || undefined}
    >
      <div className="model-card-body">
        <div className="model-card-head">
          <p className="model-card-title">{card.name}</p>
          <InfoTip label={card.name}>
            <strong>{thongSo(model.name).join(" · ")}</strong>
            <span>{model.description}</span>
            {model.note && <span>{model.note}</span>}
          </InfoTip>
          {recommended && (
            <span className="model-tag" data-highlight="brand">
              {t("Đề xuất")}
            </span>
          )}
          {model.supports_cloning && (
            <span className="model-tag">{t("Nhân bản giọng")}</span>
          )}
          {card.supports_emotions && (
            <span className="model-tag">{t("Thẻ cảm xúc")}</span>
          )}
        </div>
        <p className="model-card-summary">{card.description}</p>
        <VariantPicker
          card={card}
          current={current}
          onPick={onPick}
          shown={shown}
        />
        <Notice model={model} />
        <PackList disabled={disabled} model={model} onAddPack={onAddPack} />
      </div>

      {dangDung && <CurrentBadge />}
      {!dangDung && model.compatible !== false && (
        <ActionButton
          disabled={disabled}
          model={model}
          onAction={onAction}
          pending={pending}
        />
      )}
    </div>
  );
}

/** Lần đầu máy chủ phải dò GPU nên danh sách có thể tới chậm vài giây. */
function ModelListPlaceholder({ failed }: { failed: boolean }) {
  return (
    <div aria-live="polite" className="space-y-2" role="status">
      <p className="flex items-center gap-2 text-muted-foreground text-sm">
        <RefreshCw aria-hidden="true" className="h-4 w-4 animate-spin" />
        {failed
          ? t("Chưa lấy được danh sách mô hình. App đang tự thử lại…")
          : t("Đang lấy danh sách mô hình…")}
      </p>
      {[0, 1, 2].map((i) => (
        <div
          aria-hidden="true"
          className="h-16 animate-pulse rounded-xl border border-border bg-secondary"
          key={i}
        />
      ))}
    </div>
  );
}

/** Danh sách mô hình: mỗi mô hình một thẻ, chọn bản chạy (CPU, GPU…) ngay trong thẻ. */
export const ModelManager: React.FC<ModelManagerProps> = ({
  embedded = false,
  initialExpanded = false,
  apiUrl,
  enabled,
  onModelSwitched,
}) => {
  // Thu gon mac dinh, giong khoi API - phan lon nguoi dung khong can mo moi lan
  // vao Cai dat, va useModelDownload chi bat dau poll khi thuc su mo ra.
  const [isExpanded, setIsExpanded] = useState(initialExpanded);
  const {
    families,
    models,
    listError,
    current,
    status,
    busy,
    cancelling,
    error,
    download,
    installOfflinePack,
    apply,
    cancel,
    dismiss,
  } = useModelDownload(apiUrl, enabled && isExpanded);
  const [filter, setFilter] = useState<ModelFilter>("all");
  const [picked, setPicked] = useState<Record<string, string>>({});
  const previousModelRef = useRef<string | null>(null);
  const operationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (busy) {
      operationRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [busy]);

  // Cài xong gói ngôn ngữ thì Kokoro được nạp lại cùng tên, nên effect bên dưới
  // không thấy đổi mô hình: báo riêng để giọng và ngôn ngữ mới hiện ra.
  // Chỉ báo khi chính lần mở này thấy chuyển từ đang cài sang xong. Server giữ
  // trạng thái "ready" của lần cài trước, mà Cài đặt dựng lại ModelManager mỗi
  // lần mở, nên dựa vào trạng thái hiện tại thì mở lần nào cũng nạp lại.
  const previousStateRef = useRef(status.state);
  useEffect(() => {
    const was = previousStateRef.current;
    previousStateRef.current = status.state;
    const vuaCaiXong =
      (was === "downloading" || was === "applying") &&
      status.state === "ready" &&
      Boolean(status.pack);
    if (vuaCaiXong && current) {
      onModelSwitched?.(current);
    }
  }, [status.state, status.pack, current, onModelSwitched]);

  // Chỉ cập nhật danh sách giọng sau khi server thực sự áp dụng mô hình.
  useEffect(() => {
    if (!current || previousModelRef.current === current) {
      return;
    }
    const previous = previousModelRef.current;
    previousModelRef.current = current;
    setPicked({});
    if (previous !== null) {
      onModelSwitched?.(current);
    }
  }, [current, onModelSwitched]);

  const dangChay =
    status.state === "downloading" || status.state === "applying";

  const xuLy = (m: ModelOption) => {
    void (m.downloaded && !canCai(m) ? apply(m.id) : download(m.id));
  };
  const operationModel = models.find((m) => m.id === status.model_id);
  // Thử lại đúng việc vừa hỏng: tải gói ngôn ngữ thì tải lại gói đó.
  const thuLai = (): void => {
    if (!operationModel) {
      return;
    }
    if (status.pack) {
      download(operationModel.id, status.pack);
    } else {
      xuLy(operationModel);
    }
  };
  const coTheThuLai =
    operationModel !== undefined && operationModel.compatible !== false;

  const cards = buildCards(families, models);
  const pendingOf = (modelId: string): Pending | undefined =>
    status.model_id === modelId && dangChay
      ? (status.state as Pending)
      : undefined;
  const renderCard = (card: FamilyCard) => {
    const shown = shownVariant(card, {
      current,
      filter,
      picked: picked[card.id],
    });
    return (
      <FamilyRow
        card={card}
        current={current}
        disabled={dangChay || busy}
        key={card.id}
        onAction={xuLy}
        onAddPack={(model, p) => {
          download(model.id, p.code);
        }}
        onPick={(c, modelId) =>
          setPicked((prev) => ({ ...prev, [c.id]: modelId }))
        }
        pending={pendingOf(shown.model.id)}
        recommended={card.id === cards[0].id}
        shown={shown}
      />
    );
  };
  const visible = cards.filter((card) => matchesFilter(card, filter));
  const inGroup = (group: FamilyCard["group"]) =>
    visible.filter((card) => card.group === group);
  const preview = inGroup("preview");
  // Đang dùng hoặc đang lọc thì mở sẵn, để không giấu mất thứ người dùng tìm.
  const openPreview =
    filter !== "all" ||
    preview.some((card) => card.variants.some((v) => v.model.id === current));

  return (
    <div
      className={
        embedded
          ? "settings-model-manager"
          : "rounded-xl border border-border p-3"
      }
    >
      <button
        className="flex w-full items-center justify-between gap-2 text-left"
        hidden={embedded}
        onClick={() => setIsExpanded(!isExpanded)}
        type="button"
      >
        <span className="flex items-center gap-1.5 font-semibold text-foreground">
          <Layers className="h-4 w-4 text-brand-500" />
          <span>{t("Quản lý mô hình AI")}</span>
        </span>
        {isExpanded ? (
          <ChevronUp className="h-4 w-4 text-muted-foreground" />
        ) : (
          <ChevronDown className="h-4 w-4 text-muted-foreground" />
        )}
      </button>

      {isExpanded && (
        <div className="mt-3 space-y-4">
          <div className="model-operation-anchor" ref={operationRef}>
            <ModelOperationStatus
              busy={busy}
              cancelling={cancelling}
              error={error}
              modelName={
                status.task === "offline_pack"
                  ? (status.state === "ready" && status.message) ||
                    t("Cài từ file đã tải")
                  : (operationModel?.name ?? status.model_id ?? t("Mô hình AI"))
              }
              onCancel={cancel}
              onDismiss={dismiss}
              onRetry={coTheThuLai ? thuLai : undefined}
              status={status}
            />
          </div>
          {models.length === 0 && <ModelListPlaceholder failed={listError} />}
          <div className="model-filters">
            {cards.length > 0 &&
              FILTERS.map(({ id, label }) => (
                <button
                  aria-pressed={filter === id}
                  key={id}
                  onClick={() => setFilter(id)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            <OfflinePackPanel
              disabled={dangChay || busy}
              onPick={installOfflinePack}
            />
          </div>
          {GROUPS.map(({ id, label }) => {
            const group = inGroup(id);
            return (
              group.length > 0 && (
                <section className="model-group" key={id}>
                  <h4>{label}</h4>
                  <div className="model-list">{group.map(renderCard)}</div>
                </section>
              )
            );
          })}
          {preview.length > 0 && (
            <details
              className="model-group"
              key={String(openPreview)}
              open={openPreview}
            >
              <summary>{t("Thử nghiệm")}</summary>
              <div className="model-list">{preview.map(renderCard)}</div>
            </details>
          )}
        </div>
      )}
    </div>
  );
};
