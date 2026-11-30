import {
  DEFAULT_VISION_PROMPT,
  parseItemDraftFromText,
  type ParsedItemDraft,
} from "./zhipuVision";

// 使用指令版而不是 thinking 版：订单结构化提取需要直接返回 JSON，避免推理
// 占满上下文后 content 为空，进而被误判为“没有返回识别结果”。
export const DEFAULT_OLLAMA_MODEL = "qwen3-vl:4b-instruct";

function normalizeEndpoint(endpoint: string) {
  return endpoint
    .trim()
    .replace(/\/$/, "")
    // 用户在浏览器验证时可能复制了完整 API 地址；应用只需要电脑地址本身。
    .replace(/\/api\/(?:tags|chat)$/i, "");
}

/** 调用同一 Wi-Fi 下的 Ollama；图片直接以 Base64 传给本机视觉模型。 */
export async function parseItemFromOllama(input: {
  endpoint: string;
  imageBase64List: string[];
  model?: string;
}): Promise<ParsedItemDraft> {
  const endpoint = normalizeEndpoint(input.endpoint);
  if (!endpoint) throw new Error("Local model endpoint is empty");

  // qwen3-vl 支持思考模式。识别表单不需要展示推理过程，关闭它可避免
  // 正文被留空或大部分响应落进 thinking 字段，从而被客户端误判为无结果。
  const res = await fetch(`${endpoint}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: input.model ?? DEFAULT_OLLAMA_MODEL,
      stream: false,
      think: false,
      messages: [
        {
          role: "user",
          content: DEFAULT_VISION_PROMPT,
          images: input.imageBase64List.slice(0, 4),
        },
      ],
    }),
  });
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const message = typeof json?.error === "string" ? json.error : "Unknown local model error";
    throw new Error(`Local model request failed (${res.status}): ${message}`);
  }
  const message = json?.message as Record<string, unknown> | undefined;
  const content = message?.content;
  if (typeof content !== "string" || !content.trim()) {
    const thinking = message?.thinking;
    // 兼容旧版/个别模型把最终 JSON 放入 thinking 的情形；若其中没有 JSON，
    // 仍保留明确异常，避免用空白草稿进入手动填单。
    if (typeof thinking === "string" && thinking.includes("{")) {
      return parseItemDraftFromText(thinking);
    }
    throw new Error("Local model response missing content");
  }
  return parseItemDraftFromText(content);
}
