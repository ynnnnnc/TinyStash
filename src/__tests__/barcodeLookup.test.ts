import { findItemsByBarcodeLookup, normalizeBarcodeInput } from "../utils/barcodeLookup";
import type { Item } from "../types";

const base = (over: Partial<Item>): Item =>
  ({
    id: 1,
    user_id: 1,
    category_id: null,
    container_id: null,
    name: "Test",
    image_path: null,
    original_price: 1,
    buy_date: "2024-01-01",
    usage_count: 0,
    expected_cpu: null,
    is_durable: 1,
    pao_months: null,
    opened_date: null,
    status: "stock",
    residual_estimate: 0,
    ...over,
  }) as Item;

describe("barcodeLookup", () => {
  it("normalizeBarcodeInput trims", () => {
    expect(normalizeBarcodeInput("  690  ")).toBe("690");
  });

  it("findItemsByBarcodeLookup exact wins over partial", () => {
    const items = [
      base({ id: 1, barcode: "6901234567890" }),
      base({ id: 2, barcode: "1234567890123" }),
    ];
    expect(findItemsByBarcodeLookup(items, "6901234567890").map((i) => i.id)).toEqual([1]);
  });

  it("findItemsByBarcodeLookup matches suffix and contains when no exact", () => {
    const items = [base({ id: 1, barcode: "6901234567890" }), base({ id: 2, barcode: "1111222233334" })];
    const bySuffix = findItemsByBarcodeLookup(items, "7890");
    expect(bySuffix.map((i) => i.id)).toEqual([1]);
    const byFour = findItemsByBarcodeLookup(items, "4567");
    expect(byFour.map((i) => i.id)).toEqual([1]);
  });

  it("ignores items without barcode", () => {
    const items = [base({ id: 1, barcode: null }), base({ id: 2, barcode: "   " })];
    expect(findItemsByBarcodeLookup(items, "123")).toEqual([]);
  });
});
