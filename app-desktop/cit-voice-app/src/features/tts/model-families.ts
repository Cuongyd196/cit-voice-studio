import type { ModelFamily, ModelOption } from "./types";

/** Một bản chạy trong thẻ: nhãn ngắn ("GPU nhẹ") và mô hình của nó. */
export interface FamilyVariant {
  label: string;
  model: ModelOption;
}

export interface FamilyCard extends Omit<ModelFamily, "variants"> {
  variants: FamilyVariant[];
}

export type ModelFilter = "all" | "cloning" | "downloaded";

/** Ghép nhóm của máy chủ với danh sách mô hình; nhóm rỗng thì bỏ. */
export function buildCards(
  families: ModelFamily[],
  models: ModelOption[]
): FamilyCard[] {
  const byId = new Map(models.map((m) => [m.id, m]));
  return families
    .map((family) => ({
      ...family,
      variants: family.variants.flatMap(({ id, name }) => {
        const model = byId.get(id);
        return model ? [{ label: name, model }] : [];
      }),
    }))
    .filter((card) => card.variants.length > 0);
}

/** Bản hợp với máy: bản GPU đầu tiên chạy được, không có thì bản CPU đầu tiên. */
export function bestVariant(card: FamilyCard): FamilyVariant | undefined {
  const usable = card.variants.filter((v) => v.model.compatible !== false);
  return usable.find((v) => v.model.device === "cuda") ?? usable[0];
}

/** Bản hiện sẵn trên thẻ: người dùng vừa chọn > đang dùng > (khi lọc "Đã tải")
 *  bản đã tải > bản hợp với máy. */
export function shownVariant(
  card: FamilyCard,
  options: { current: string | null; filter: ModelFilter; picked?: string }
): FamilyVariant {
  const byId = (id?: string | null) =>
    card.variants.find((v) => v.model.id === id);
  const best = bestVariant(card);
  const downloaded =
    options.filter === "downloaded" && !best?.model.downloaded
      ? card.variants.find((v) => v.model.downloaded)
      : undefined;
  return (
    byId(options.picked) ??
    byId(options.current) ??
    downloaded ??
    best ??
    card.variants[0]
  );
}

export function matchesFilter(card: FamilyCard, filter: ModelFilter): boolean {
  if (filter === "cloning") {
    return card.variants.some((v) => v.model.supports_cloning);
  }
  if (filter === "downloaded") {
    return card.variants.some((v) => v.model.downloaded);
  }
  return true;
}
