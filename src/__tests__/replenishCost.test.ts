import { parseReplenishSubmit, autoCalcReplenishCost, suggestUnitPrice } from "../utils/replenishCost";

describe("replenishCost", () => {
  it("suggests unit price from totals", () => {
    expect(suggestUnitPrice({ original_price: 30, quantity_total: 3 })).toBe(10);
  });

  it("auto-calculates total from unit price and amount", () => {
    expect(autoCalcReplenishCost("2", "9.5")).toBe("19.00");
  });

  it("parses valid replenish submit", () => {
    const result = parseReplenishSubmit({
      amountRaw: "3",
      unitPriceRaw: "10",
      costRaw: "",
      unitLabel: "支",
    });
    expect(result).toEqual({ ok: true, amount: 3, finalCost: 30 });
  });
});
