import type { Item } from "../types";

export function normalizeItemNameForMatch(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[，。、；：""''（）()\[\]【】]/g, "");
}

function isActiveForDuplicate(it: Item): boolean {
  return it.status !== "disposed";
}

/**
 * 同条码（trim 后一致）优先；否则名称规范化后相等，或较长一方包含较短一方（较短至少 2 字）。
 */
export function findDuplicateCandidates(
  items: Item[],
  input: { name: string; barcode: string | null | undefined; excludeItemId?: number }
): Item[] {
  const exclude = input.excludeItemId;
  const pool = items.filter((it) => it.id !== exclude && isActiveForDuplicate(it));
  const bc = input.barcode?.trim();
  if (bc) {
    const byBarcode = pool.filter((it) => (it.barcode ?? "").trim() === bc);
    if (byBarcode.length > 0) return byBarcode;
  }
  const norm = normalizeItemNameForMatch(input.name);
  if (norm.length < 2) return [];
  const byName = pool.filter((it) => {
    const n = normalizeItemNameForMatch(it.name);
    if (n === norm) return true;
    if (n.length < 2 || norm.length < 2) return false;
    const short = norm.length <= n.length ? norm : n;
    const long = norm.length > n.length ? norm : n;
    if (short.length < 2) return false;
    return long.includes(short);
  });
  return byName;
}

export function canReplenishDuplicate(it: Item): boolean {
  if (it.is_durable) return false;
  if ((it.is_misc_bundle ?? 0) === 1) return false;
  if (it.status === "wish" || it.status === "disposed") return false;
  return true;
}
