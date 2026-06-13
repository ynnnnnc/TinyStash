import type { EventLog, Item } from "../types";
import { getItemTypeCode } from "./itemType";

export type TimelineAccent = "durable" | "consumable" | "neutral";

/** 与界面筛选芯片一致 */
export const TIMELINE_FILTER_KEYS = [
  "all",
  "inbound",
  "open",
  "use",
  "move",
  "dispose",
  "replenish",
  "wish_misc",
  "other",
] as const;

export type TimelineFilterKey = (typeof TIMELINE_FILTER_KEYS)[number];

export const TIMELINE_FILTER_LABELS: Record<TimelineFilterKey, string> = {
  all: "全部",
  inbound: "入仓",
  open: "开封",
  use: "使用",
  move: "移动",
  dispose: "处置",
  replenish: "补货",
  wish_misc: "心愿/杂物",
  other: "其他",
};

export function eventMatchesTimelineFilter(ev: EventLog, key: TimelineFilterKey): boolean {
  if (key === "all") return true;
  const t = ev.event_type;
  switch (key) {
    case "inbound":
      return t === "入仓";
    case "open":
      return t === "开封";
    case "use":
      return t === "记录使用" || t === "耗尽";
    case "move":
      return t === "移动";
    case "dispose":
      return t === "处置闭环";
    case "replenish":
      return t === "补货";
    case "wish_misc":
      return t === "心愿" || t === "心愿达成" || t === "杂物堆";
    case "other":
      return !(
        t === "入仓" ||
        t === "开封" ||
        t === "记录使用" ||
        t === "耗尽" ||
        t === "移动" ||
        t === "处置闭环" ||
        t === "补货" ||
        t === "心愿" ||
        t === "心愿达成" ||
        t === "杂物堆"
      );
    default:
      return true;
  }
}

function accentForItem(item: Item | undefined): TimelineAccent {
  if (!item) return "neutral";
  if ((item.is_misc_bundle ?? 0) === 1) return "neutral";
  const t = getItemTypeCode(item as any);
  if (t === 0) return "consumable";
  if (t === 1) return "durable";
  return "neutral";
}

/** 耐用品相关 → 蓝；消耗品相关 → 绿；其余中性 */
export function timelineAccentForEvent(ev: EventLog, item: Item | undefined): TimelineAccent {
  const t = ev.event_type;
  if (t === "开封" || t === "记录使用" || t === "耗尽" || t === "补货") {
    return accentForItem(item) === "durable" ? "durable" : "consumable";
  }
  if (t === "入仓" && item && getItemTypeCode(item as any) === 0) return "consumable";
  if (t === "入仓" && item && getItemTypeCode(item as any) === 1) return "durable";
  if (t === "心愿" || t === "心愿达成" || t === "杂物堆") return "neutral";
  if (t === "移动" || t === "状态变更" || t === "处置闭环") return "neutral";
  return "neutral";
}

/** 管家短句（模板，非 LLM） */
export function timelineButlerLine(ev: EventLog, item: Item | undefined): string {
  const t = ev.event_type;
  const name = item?.name ?? "这件物品";
  const type = item ? getItemTypeCode(item as any) : null;
  switch (t) {
    case "入仓":
      return type === 0
        ? `小仓：「${name}」新批次已就位，记得开封后我会帮你盯保质期节奏。`
        : type === 2
          ? `小仓：「${name}」服务已入册，之后每次记录使用都会让单次成本更清晰。`
          : `小仓：「${name}」已入册，日均成本会随陪伴时间慢慢摊薄。`;
    case "开封":
      return `小仓：已为你开启使用计时，开封周期与单次成本会更准。`;
    case "记录使用":
      return type === 0
        ? `小仓：消耗已记下，库存与批次我会继续帮你对齐。`
        : type === 2
          ? `小仓：服务已记一次，单次成本会更接近真实体验。`
          : `小仓：有使用记录，回本进度又悄悄前进了一点。`;
    case "耗尽":
      return `小仓：当前批次见底了，需要的话可以去补一条新货。`;
    case "移动":
      return `小仓：位置已更新，下次搜索「空间」也能找到它。`;
    case "补货":
      return `小仓：补货完成，批次栈里又多了一位新成员。`;
    case "处置闭环":
      return `小仓：这段陪伴归档了，感谢你愿意认真收尾。`;
    case "心愿":
      return `小仓：先记在心愿里，入手后再转正就好。`;
    case "心愿达成":
      return `小仓：从心愿到入仓，欢迎正式成为库存一员。`;
    case "杂物堆":
      return `小仓：杂物堆打包好了，清单里的关键词也能被搜到。`;
    case "状态变更":
      return `小仓：状态已调整，时间线替你留痕。`;
    default:
      return `小仓：已记下这条动态。`;
  }
}
