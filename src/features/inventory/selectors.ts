import type { Item } from "../../types";
import { getItemTypeCode } from "../../utils/itemType";

export type InventoryPartition = {
  stockLike: Item[];
  consumables: Item[];
  durables: Item[];
  services: Item[];
  wishes: Item[];
  disposed: Item[];
};

export function partitionInventory(items: Item[]): InventoryPartition {
  const stockLike = items.filter((item) => item.status !== "wish" && item.status !== "disposed");
  return {
    stockLike,
    consumables: stockLike.filter((item) => getItemTypeCode(item) === 0),
    durables: stockLike.filter((item) => getItemTypeCode(item) === 1),
    services: stockLike.filter((item) => getItemTypeCode(item) === 2),
    wishes: items.filter((item) => item.status === "wish"),
    disposed: items.filter((item) => item.status === "disposed"),
  };
}
