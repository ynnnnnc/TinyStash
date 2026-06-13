import type { Item } from "../types";
import { getPaybackProgress } from "./cpu";
import { getItemTypeCode } from "./itemType";

export function addMonths(dateIso: string, months: number): Date | null {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return null;
  d.setMonth(d.getMonth() + months);
  return d;
}

export function daysUntilExpiry(item: Item): number | null {
  if (getItemTypeCode(item as any) !== 0) return null;
  if (item.status !== "using" || !item.opened_date || !item.pao_months) return null;
  const end = addMonths(item.opened_date, item.pao_months);
  if (!end) return null;
  return Math.ceil((end.getTime() - Date.now()) / 86400000);
}

export function daysSinceOpen(dateIso: string): number {
  const t = new Date(dateIso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.floor((Date.now() - t) / 86400000);
}

export type AttentionOptions = {
  expiryWindowDays: number;
  lowStockThreshold: number;
  dustDays: number;
};

export type ExpiringRow = { item: Item; days: number };

/** 与首页「优先级关注」同源：临期、低库存、吃灰、回本未达标（耐用品）；杂物堆不参与预警。 */
export function computeAttentionSignals(items: Item[], opts: AttentionOptions) {
  const { expiryWindowDays, lowStockThreshold, dustDays } = opts;
  const signalItems = items.filter((i) => (i.is_misc_bundle ?? 0) !== 1);
  const using = signalItems.filter((i) => i.status === "using");
  const usingDurables = using.filter((i) => getItemTypeCode(i as any) === 1);
  const usingConsumables = using.filter((i) => getItemTypeCode(i as any) === 0);
  const usingServices = using.filter((i) => getItemTypeCode(i as any) === 2);

  const expiring: ExpiringRow[] = usingConsumables
    .map((item) => ({ item, days: daysUntilExpiry(item) }))
    .filter((x): x is ExpiringRow => x.days != null && x.days <= expiryWindowDays)
    .sort((a, b) => a.days - b.days);

  const lowPaybackDurables = [...usingDurables, ...usingServices]
    .map((item) => ({ item, pct: getPaybackProgress(item) }))
    .filter((x) => x.pct < 100)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 4);

  const lowStock =
    lowStockThreshold <= 0
      ? []
      : usingConsumables
          .filter((i) => {
            const rem = i.quantity_remaining ?? 0;
            return rem > 0 && rem <= lowStockThreshold;
          })
          .sort((a, b) => (a.quantity_remaining ?? 0) - (b.quantity_remaining ?? 0))
          .slice(0, 5);

  const dustSuspects =
    dustDays <= 0
      ? []
      : usingDurables
          .filter((i) => {
            if (!i.opened_date) return false;
            if ((i.usage_count ?? 0) > 0) return false;
            return daysSinceOpen(i.opened_date) >= dustDays;
          })
          .slice(0, 5);

  const usingRatio = signalItems.length ? using.length / signalItems.length : 0;
  const urgentCutoff = Math.min(30, expiryWindowDays);
  const urgentExpiry = expiring.filter((x) => x.days <= urgentCutoff).length;
  const penalty = Math.min(urgentExpiry * 6, 24);
  const assetHealth = Math.max(0, Math.min(100, Math.round(52 + usingRatio * 48 - penalty)));

  return {
    expiring: expiring.slice(0, 5),
    lowPaybackDurables,
    lowStock,
    dustSuspects,
    usingCount: using.length,
    expiringCount: expiring.length,
    assetHealth,
  };
}

/** 计入资产与成本统计的物品（排除心愿与处置） */
export function stockLikeItems(items: Item[]) {
  return items.filter((i) => i.status !== "wish" && i.status !== "disposed");
}
