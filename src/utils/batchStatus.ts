const batchStatusText: Record<string, string> = {
  stock: "未开封",
  using: "使用中",
  disposed: "已耗尽",
};

export function getBatchStatusText(status: string): string {
  return batchStatusText[status] ?? status;
}
