import { canReplenishDuplicate, findDuplicateCandidates, normalizeItemNameForMatch } from "../utils/duplicateItemMatch";
import type { Item } from "../types";

const item = (over: Partial<Item>): Item =>
  ({
    id: 1,
    user_id: 1,
    category_id: null,
    container_id: null,
    name: "牙膏",
    image_path: null,
    original_price: 10,
    buy_date: "2024-01-01",
    usage_count: 0,
    expected_cpu: null,
    is_durable: 0,
    pao_months: 12,
    opened_date: null,
    status: "stock",
    residual_estimate: 0,
    barcode: "6901234567890",
    ...over,
  }) as Item;

describe("duplicateItemMatch", () => {
  it("normalizeItemNameForMatch trims and collapses whitespace", () => {
    expect(normalizeItemNameForMatch("  高露洁  牙膏  ")).toBe("高露洁 牙膏");
  });

  it("findDuplicateCandidates matches barcode first", () => {
    const items = [
      item({ id: 1, barcode: "111", name: "A" }),
      item({ id: 2, barcode: "6901234567890", name: "B" }),
    ];
    const d = findDuplicateCandidates(items, { name: "无关", barcode: "6901234567890" });
    expect(d.map((x) => x.id)).toEqual([2]);
  });

  it("findDuplicateCandidates excludes disposed", () => {
    const items = [item({ id: 1, status: "disposed", barcode: "6901234567890" })];
    expect(findDuplicateCandidates(items, { name: "x", barcode: "6901234567890" })).toEqual([]);
  });

  it("canReplenishDuplicate false for durable and misc", () => {
    expect(canReplenishDuplicate(item({ is_durable: 1 }))).toBe(false);
    expect(canReplenishDuplicate(item({ is_misc_bundle: 1 }))).toBe(false);
    expect(canReplenishDuplicate(item({ status: "wish" }))).toBe(false);
    expect(canReplenishDuplicate(item({ is_durable: 0 }))).toBe(true);
  });
});
