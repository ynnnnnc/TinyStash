import type { Item } from "../types";

export type ItemSearchExtras = {
  /** 当前物品所在空间名称，用于「搜位置」与仓库列表对齐 */
  containerName?: string | null;
};

/** 常见口语/类别词 → 名称中可能出现的英文或品牌片段（用于「搜手机」能命中 iPhone 等） */
const QUERY_ALIASES: Record<string, string[]> = {
  手机: ["phone", "iphone", "ipad", "pixel", "galaxy", "华为", "小米", "oppo", "vivo", "三星", "安卓", "mobile", "蜂窝", "5g", "4g"],
  电话: ["phone", "iphone", "座机", "sim"],
  电脑: ["mac", "book", "laptop", "笔记本", "surface", "thinkpad", "imac", "pc"],
  耳机: ["airpod", "headphone", "earbud", "buds", "索尼", "bose"],
  相机: ["camera", "canon", "nikon", "sony", "fuji", "镜头"],
};

function normalize(s: string) {
  return s.trim().toLowerCase();
}

function tokensMatchName(nameNorm: string, token: string): boolean {
  if (!token) return false;
  if (nameNorm.includes(token)) return true;
  const aliases = QUERY_ALIASES[token];
  if (aliases?.some((a) => nameNorm.includes(a.toLowerCase()))) return true;
  return false;
}

/** 仓库/列表/时间线：名称、条码、存放空间、杂物堆清单标签；支持少量中文别名 */
export function itemMatchesQuery(
  item: Item,
  queryNormalized: string,
  extras?: ItemSearchExtras
): boolean {
  const q = queryNormalized.trim().toLowerCase();
  if (!q) return true;
  const nameNorm = item.name.toLowerCase();
  if (nameNorm.includes(q)) return true;
  if (item.barcode?.toLowerCase().includes(q)) return true;
  const space = extras?.containerName?.trim();
  if (space && space.toLowerCase().includes(q)) return true;
  if ((item.is_misc_bundle ?? 0) === 1 && item.misc_tags?.trim()) {
    try {
      const arr = JSON.parse(item.misc_tags) as unknown;
      if (Array.isArray(arr) && arr.some((s) => String(s).toLowerCase().includes(q))) return true;
    } catch {
      /* ignore */
    }
    if (item.misc_tags.toLowerCase().includes(q)) return true;
  }
  /** 整句别名：如「手机」拆成 token 命中 iPhone */
  const parts = q.split(/\s+/).filter(Boolean);
  for (const p of parts) {
    if (tokensMatchName(nameNorm, p)) return true;
  }
  /** 未分词整词：直接查别名表 key */
  if (QUERY_ALIASES[q]) {
    if (tokensMatchName(nameNorm, q)) return true;
  }
  return false;
}
