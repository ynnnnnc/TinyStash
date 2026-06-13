import { getItemCpu, getServiceDailyFloor } from "../utils/cpu";
import type { Item } from "../types";

function makeDurableItem(daysAgo: number, original_price: number, residual_estimate: number): Item {
  const buy = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000);
  return {
    id: 1,
    user_id: 1,
    category_id: null,
    container_id: null,
    name: "durable",
    image_path: null,
    original_price,
    buy_date: buy.toISOString(),
    usage_count: 0,
    expected_cpu: null,
    is_durable: 1,
    pao_months: null,
    opened_date: null,
    status: "stock",
    residual_estimate,
  };
}

describe("cpu", () => {
  it("durable cpu = (price-residual)/days", () => {
    const daysAgo = 30;
    const original_price = 1000;
    const residual_estimate = 200;
    const item = makeDurableItem(daysAgo, original_price, residual_estimate);

    const start = new Date(item.buy_date).getTime();
    const diffDays = Math.max(1, Math.floor((Date.now() - start) / (1000 * 60 * 60 * 24)));
    const expected = Math.max(0, original_price - residual_estimate) / diffDays;

    expect(getItemCpu(item)).toBeCloseTo(expected, 6);
  });

  it("consumable cpu = 0 when usage_count is 0", () => {
    const item: Item = {
      id: 2,
      user_id: 1,
      category_id: null,
      container_id: null,
      name: "consumable",
      image_path: null,
      original_price: 300,
      buy_date: new Date().toISOString(),
      usage_count: 0,
      expected_cpu: null,
      is_durable: 0,
      pao_months: null,
      opened_date: null,
      status: "stock",
      residual_estimate: 0,
    };

    expect(getItemCpu(item)).toBe(0);
  });

  it("service daily floor = price / valid days when item_type=2 and quantity_total set", () => {
    const item: Item = {
      id: 3,
      user_id: 1,
      category_id: null,
      container_id: null,
      name: "gym",
      image_path: null,
      original_price: 3600,
      buy_date: new Date().toISOString(),
      usage_count: 0,
      expected_cpu: null,
      is_durable: 1,
      item_type: 2,
      pao_months: null,
      opened_date: null,
      status: "using",
      residual_estimate: 0,
      quantity_total: 360,
      quantity_remaining: null,
      unit_label: "次",
    };
    expect(getServiceDailyFloor(item)).toBeCloseTo(10, 6);
  });
});

