export type ParsedItemDraft = {
  name?: string;
  original_price?: number;
  buy_date?: string;
  icon_emoji?: string;
  /** 类别关键词，将与本地已有分类名称做模糊匹配 */
  category_name?: string;
  /** stock | using | wish */
  status?: string;
  /** consumable | durable | service */
  billing_mode?: string;
};

const ZHIPU_VISION_ENDPOINT = "https://open.bigmodel.cn/api/paas/v4/chat/completions";
/** 智谱当前文档提供的视觉 Flash 模型。 */
const ZHIPU_MODEL = "glm-4.6v-flash";

function stringifyModelContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (part && typeof part === "object" && "text" in part) return String((part as { text?: string }).text ?? "");
        return "";
      })
      .join("");
  }
  return "";
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  let t = text.trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) t = fenced[1].trim();

  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  if (first === -1 || last === -1 || last <= first) return null;
  const maybe = t.slice(first, last + 1);
  try {
    const obj = JSON.parse(maybe) as Record<string, unknown>;
    return obj && typeof obj === "object" ? obj : null;
  } catch {
    return null;
  }
}

function extractChineseDate(s: string): string | undefined {
  const m = s.match(/(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (m) {
    const mm = m[2].padStart(2, "0");
    const dd = m[3].padStart(2, "0");
    return `${m[1]}-${mm}-${dd}`;
  }
  return undefined;
}

function extractIsoDate(input: unknown): string | undefined {
  const s = typeof input === "string" ? input : "";
  if (!s) return undefined;
  const cn = extractChineseDate(s);
  if (cn) return cn;
  const m = s.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const m2 = s.match(/\b(20\d{2})[\/.](\d{2})[\/.](\d{2})\b/);
  if (m2) return `${m2[1]}-${m2[2]}-${m2[3]}`;
  return undefined;
}

function parsePriceField(input: unknown): number | undefined {
  if (typeof input === "number" && Number.isFinite(input)) return input;
  if (typeof input !== "string") return undefined;
  const cleaned = input
    .replace(/[,，]/g, "")
    .replace(/[¥￥元\s]/g, "")
    .match(/(\d+(?:\.\d+)?)/);
  if (!cleaned) return undefined;
  const n = Number(cleaned[1]);
  return Number.isFinite(n) ? n : undefined;
}

export function normalizeBillingMode(raw: unknown): "consumable" | "durable" | "service" | undefined {
  const t = String(raw ?? "").trim();
  if (!t) return undefined;
  const low = t.toLowerCase();
  if (low.includes("consumable") || /易耗|消耗品|快消|日用品/.test(t)) return "consumable";
  if (low.includes("durable") || /耐用品|按天|折旧/.test(t)) return "durable";
  if (low.includes("service") || /服务清单|订阅|会员|年卡|次卡|权益/.test(t)) return "service";
  return undefined;
}

export function billingModeToItemTypes(
  mode: string | undefined
): { item_type: 0 | 1 | 2; is_durable: 0 | 1 } {
  const b = normalizeBillingMode(mode);
  if (b === "consumable") return { item_type: 0, is_durable: 0 };
  if (b === "service") return { item_type: 2, is_durable: 1 };
  return { item_type: 1, is_durable: 1 };
}

export function normalizeStatus(raw: unknown): "stock" | "using" | "wish" | undefined {
  const t = String(raw ?? "").trim();
  if (!t) return undefined;
  const low = t.toLowerCase();
  if (low === "stock" || /库存|待开封|未开封/.test(t)) return "stock";
  if (low === "using" || /使用中|已开封/.test(t)) return "using";
  if (low === "wish" || /心愿/.test(t)) return "wish";
  return undefined;
}

export const DEFAULT_VISION_PROMPT =
  "你是购物小票/订单截图解析助手。请从图片中提取信息，只输出一个 JSON 对象（不要 markdown、不要代码围栏、不要任何解释），字段与约束如下：\n" +
  "- name: string，商品全称\n" +
  "- original_price: number，实付人民币总价（纯数字）；若只有单价×数量请自行相乘估算总价\n" +
  "- buy_date: string，购买/下单日期，格式 YYYY-MM-DD；实在没有则填 null\n" +
  "- icon_emoji: string，一个代表性 emoji；不确定则 null\n" +
  "- category_name: string，简短类别名（如：数码设备、耳机、厨具、洗护）；不确定则 null\n" +
  "- status: string，仅 \"stock\" | \"using\" | \"wish\"：用户更希望的入库记录方式（默认 stock）\n" +
  "- billing_mode: string，仅 \"consumable\" | \"durable\" | \"service\"：易耗品按量、耐用品按天折旧、服务/会员按次或权益期\n" +
  "若某项无法判断，请省略该字段或填 null。";

export function parseItemDraftFromText(content: string): ParsedItemDraft {
  if (!content.trim()) throw new Error("AI response missing content");

  const parsed = extractJsonObject(content);
  if (!parsed) throw new Error("AI response not in JSON format");

  const priceRaw = parsed.original_price ?? parsed.price ?? parsed.total_price ?? parsed.pay_amount;
  const draft: ParsedItemDraft = {
    name: typeof parsed.name === "string" ? parsed.name : undefined,
    original_price: parsePriceField(priceRaw),
    buy_date: extractIsoDate(parsed.buy_date),
    icon_emoji: typeof parsed.icon_emoji === "string" ? parsed.icon_emoji : undefined,
    category_name: typeof parsed.category_name === "string" ? parsed.category_name : undefined,
    status: typeof parsed.status === "string" ? parsed.status : undefined,
    billing_mode: typeof parsed.billing_mode === "string" ? parsed.billing_mode : undefined,
  };

  const bm = normalizeBillingMode(draft.billing_mode);
  if (bm) draft.billing_mode = bm;

  const st = normalizeStatus(draft.status);
  if (st) draft.status = st;

  if (draft.original_price != null && !Number.isFinite(draft.original_price)) {
    draft.original_price = undefined;
  }

  if (draft.icon_emoji != null) {
    const s = draft.icon_emoji.trim();
    draft.icon_emoji = s.length > 0 ? s : undefined;
  }

  return draft;
}

export async function parseItemFromImage(input: {
  imageBase64?: string;
  imageBase64List?: string[];
  apiKey: string;
  prompt?: string;
}): Promise<ParsedItemDraft> {
  const prompt = input.prompt ?? DEFAULT_VISION_PROMPT;
  const images = (input.imageBase64List?.length ? input.imageBase64List : [input.imageBase64])
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .slice(0, 4);
  if (images.length === 0) throw new Error("No receipt image provided");

  const body = {
    model: ZHIPU_MODEL,
    stream: false,
    messages: [
      {
        role: "user",
        content: [
          ...images.map((imageBase64) => ({
            type: "image_url",
            image_url: {
              url: `data:image/jpeg;base64,${imageBase64}`,
            },
          })),
          { type: "text", text: prompt },
        ],
      },
    ],
  };

  const res = await fetch(ZHIPU_VISION_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.apiKey}`,
    },
    body: JSON.stringify(body),
  });

  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const msg =
      (json?.message as string) ??
      ((json?.error as Record<string, unknown>)?.message as string) ??
      "Unknown AI request error";
    throw new Error(`AI request failed (${res.status}): ${typeof msg === "string" ? msg : "Unknown error"}`);
  }

  const choice0 = (json?.choices as Record<string, unknown>[] | undefined)?.[0] as
    | Record<string, unknown>
    | undefined;
  const message = choice0?.message as Record<string, unknown> | undefined;
  const rawContent =
    message?.content ?? choice0?.text ?? json?.result ?? (json?.data as Record<string, unknown> | undefined)?.content;

  const content = stringifyModelContent(rawContent);

  return parseItemDraftFromText(content);
}
