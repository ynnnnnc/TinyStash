import { itemMatchesQuery } from "../utils/itemSearch";
import type { Item } from "../types";

const item = (over: Partial<Item>): Item =>
  ({
    id: 1,
    user_id: 1,
    category_id: null,
    container_id: 1,
    name: "文具堆",
    image_path: null,
    original_price: 20,
    buy_date: "2024-01-01",
    usage_count: 0,
    expected_cpu: null,
    is_durable: 1,
    pao_months: null,
    opened_date: null,
    status: "stock",
    residual_estimate: 0,
    is_misc_bundle: 1,
    misc_tags: '["中性笔x5","橡皮x2"]',
    ...over,
  }) as Item;

describe("itemMatchesQuery", () => {
  it("matches misc_tags JSON entries", () => {
    expect(itemMatchesQuery(item({}), "中性笔", { containerName: "书房" })).toBe(true);
    expect(itemMatchesQuery(item({}), "钢笔", { containerName: "书房" })).toBe(false);
  });

  it("matches container name", () => {
    expect(itemMatchesQuery(item({ name: "堆" }), "书房", { containerName: "书房抽屉" })).toBe(true);
  });

  it("matches Chinese alias to English product name", () => {
    expect(itemMatchesQuery(item({ name: "iPhone17 Pro", misc_tags: null, is_misc_bundle: 0 }), "手机", {})).toBe(true);
  });
});
