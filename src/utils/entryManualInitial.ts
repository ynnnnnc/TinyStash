import type { Item, ItemStatus } from "../types";

/** 与 `EntryManualScreen` 的 `route.params.initial` 对齐 */
export type EntryManualInitial = {
  name?: string;
  original_price?: number;
  buy_date?: string;
  /** 0 易耗品 / 1 耐用品 / 2 服务；编辑时必须带回，否则会与 is_durable 推导不一致 */
  item_type?: number | null;
  is_durable?: number;
  status?: ItemStatus;
  pao_months?: number | null;
  residual_estimate?: number;
  category_id?: number | null;
  container_id?: number | null;
  quantity_total?: number | null;
  quantity_remaining?: number | null;
  unit_label?: string | null;
  image_path?: string | null;
  icon_emoji?: string | null;
  barcode?: string | null;
  is_misc_bundle?: number;
  misc_tags?: string | null;
  __ai_raw?: unknown;
};

export function toEntryManualInitial(item: Item): EntryManualInitial {
  return {
    name: item.name,
    original_price: item.original_price,
    buy_date: item.buy_date,
    item_type: item.item_type ?? null,
    is_durable: item.is_durable,
    status: item.status,
    pao_months: item.pao_months,
    residual_estimate: item.residual_estimate,
    category_id: item.category_id,
    container_id: item.container_id,
    quantity_total: item.quantity_total,
    quantity_remaining: item.quantity_remaining,
    unit_label: item.unit_label,
    image_path: item.image_path,
    icon_emoji: item.icon_emoji ?? null,
    barcode: item.barcode ?? null,
    is_misc_bundle: item.is_misc_bundle,
    misc_tags: item.misc_tags ?? null,
  };
}
