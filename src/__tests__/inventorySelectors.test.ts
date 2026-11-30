import { partitionInventory } from "../features/inventory/selectors";
import type { Item } from "../types";

function item(id: number, status: Item["status"], itemType: 0 | 1 | 2): Item {
  return {
    id,
    user_id: 1,
    category_id: null,
    container_id: null,
    name: `物品 ${id}`,
    image_path: null,
    original_price: 1,
    buy_date: "2026-08-01",
    usage_count: 0,
    expected_cpu: null,
    is_durable: itemType === 0 ? 0 : 1,
    item_type: itemType,
    pao_months: null,
    opened_date: null,
    status,
    residual_estimate: 0,
  } as Item;
}

describe("inventory selectors", () => {
  it("keeps wish and disposed items out of active type groups", () => {
    const result = partitionInventory([
      item(1, "stock", 0),
      item(2, "using", 1),
      item(3, "stock", 2),
      item(4, "wish", 1),
      item(5, "disposed", 0),
    ]);

    expect(result.stockLike.map(({ id }) => id)).toEqual([1, 2, 3]);
    expect(result.consumables.map(({ id }) => id)).toEqual([1]);
    expect(result.durables.map(({ id }) => id)).toEqual([2]);
    expect(result.services.map(({ id }) => id)).toEqual([3]);
    expect(result.wishes.map(({ id }) => id)).toEqual([4]);
    expect(result.disposed.map(({ id }) => id)).toEqual([5]);
  });
});
