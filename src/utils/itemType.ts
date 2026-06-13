import type { Item } from "../types";

export type ItemTypeCode = 0 | 1 | 2; // 0 consumable / 1 durable / 2 service

export function getItemTypeCode(item: Pick<Item, "item_type" | "is_durable">): ItemTypeCode {
  const v = (item as any).item_type;
  if (v === 0 || v === 1 || v === 2) return v;
  return item.is_durable ? 1 : 0;
}

export function itemTypeLabel(item: Pick<Item, "item_type" | "is_durable">): "易耗品" | "耐用品" | "服务清单" {
  const t = getItemTypeCode(item);
  if (t === 2) return "服务清单";
  if (t === 1) return "耐用品";
  return "易耗品";
}

export function isDurableLike(item: Pick<Item, "item_type" | "is_durable">) {
  return getItemTypeCode(item) === 1;
}

export function isConsumableLike(item: Pick<Item, "item_type" | "is_durable">) {
  return getItemTypeCode(item) === 0;
}

export function isServiceLike(item: Pick<Item, "item_type" | "is_durable">) {
  return getItemTypeCode(item) === 2;
}

