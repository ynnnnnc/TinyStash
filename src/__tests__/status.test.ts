import { getItemStatusLabel, getStatusText, isConsumableDepleted } from "../state/status";

describe("status text", () => {
  it("returns correct chinese text", () => {
    expect(getStatusText("stock")).toBe("在库备用");
    expect(getStatusText("using")).toBe("正在使用");
  });

  it("shows 待补货 when consumable stock is empty but not disposed", () => {
    expect(
      getItemStatusLabel({ status: "using", is_durable: 0, quantity_remaining: 0 })
    ).toBe("待补货");
    expect(isConsumableDepleted({ status: "using", is_durable: 0, quantity_remaining: 0 })).toBe(true);
  });

  it("keeps disposed label for intentionally disposed items", () => {
    expect(
      getItemStatusLabel({ status: "disposed", is_durable: 0, quantity_remaining: 0 })
    ).toBe("已处置");
  });
});

