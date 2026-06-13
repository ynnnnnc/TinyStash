/** 从物品名称做一个轻量的 emoji 推断（用于 AI 未返回 icon_emoji 的兜底）。 */
export function inferIconEmojiFromName(name: string | null | undefined): string | null {
  const s = (name ?? "").trim();
  if (!s) return null;

  const has = (kw: string) => s.includes(kw);

  // 数码
  if (has("耳机") || has("耳麦")) return "🎧";
  if (has("相机") || has("镜头") || has("镜头盖")) return "📷";
  if (has("手机") || has("iPhone") || has("小米") || has("华为")) return "📱";
  if (has("平板") || has("iPad") || has("Pad")) return "⌚";
  if (has("电脑") || has("笔记本") || has("Laptop") || has("Mac")) return "💻";
  if (has("手表") || has("手錶")) return "⌚";

  // 家居/工具
  if (has("灯") || has("台灯") || has("照明")) return "💡";
  if (has("充电") || has("充电器") || has("适配器") || has("线")) return "🔌";
  if (has("插座") || has("电源")) return "🔌";
  if (has("电池") || has("电池组")) return "🔋";
  if (has("螺丝") || has("螺丝刀")) return "🔧";

  // 清洁/个护
  if (has("洗") || has("清洁") || has("洁") || has("去污")) return "🧼";
  if (has("护肤") || has("乳") || has("霜") || has("精华")) return "🧴";
  if (has("牙") || has("牙刷")) return "🪥";

  // 食饮/餐厨
  if (has("咖啡") || has("美式") || has("拿铁") || has("豆")) return "☕";
  if (has("茶") || has("普洱") || has("乌龙")) return "🍵";
  if (has("杯") || has("水杯") || has("瓶")) return "🫖";

  // 穿戴/出行
  if (has("衣") || has("T恤") || has("衬衫")) return "👕";
  if (has("裤") || has("牛仔")) return "👖";
  if (has("鞋") || has("运动鞋")) return "👟";
  if (has("包") || has("背包") || has("钱包")) return "👜";
  if (has("行李") || has("箱包") || has("旅行")) return "🧳";
  if (has("汽车") || has("车")) return "🚗";

  // 食物（退而求其次）
  if (has("猫")) return "🐈";
  if (has("狗")) return "🐕";

  // 默认：用 📦 作为安全兜底
  return "📦";
}

