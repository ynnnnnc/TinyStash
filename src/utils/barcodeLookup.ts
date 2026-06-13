import type { Item } from "../types";

export function normalizeBarcodeInput(v: string) {
  return (v ?? "").trim();
}

/**
 * 先精确匹配条码；若无，则用后缀/包含匹配（支持文档中的「末几位」模糊查找）。
 */
export function findItemsByBarcodeLookup(items: Item[], raw: string): Item[] {
  const v = normalizeBarcodeInput(raw);
  if (!v) return [];
  const withBarcode = items.filter((it) => (it.barcode ?? "").trim().length > 0);
  const exact = withBarcode.filter((it) => (it.barcode ?? "").trim() === v);
  if (exact.length) return exact;
  return withBarcode.filter((it) => {
    const b = (it.barcode ?? "").trim();
    if (b.endsWith(v)) return true;
    if (v.length >= 4 && b.includes(v)) return true;
    return false;
  });
}
