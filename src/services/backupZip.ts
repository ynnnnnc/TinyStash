import JSZip from "jszip";
import * as FileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";
import type { Batch, Category, Container, EventLog, Item } from "../types";

const JSON_NAME = "tingstash-backup.json";

export type ZipExportEstimate = {
  imageCount: number;
  missingImageCount: number;
  jsonBytes: number;
  imageBytes: number;
  totalBytes: number;
};

export type ZipCompressOptions = {
  maxWidth: number;
  quality: number;
};

export type ZipExportDualEstimate = {
  original: ZipExportEstimate;
  compressed: ZipExportEstimate;
};

function extFromUri(uri: string): string {
  const clean = uri.split("?")[0] ?? uri;
  const m = clean.match(/\.([a-z0-9]+)$/i);
  return m ? `.${m[1].toLowerCase()}` : ".jpg";
}

function toBytesJson(payload: unknown): number {
  return new TextEncoder().encode(JSON.stringify(payload)).length;
}

/** 导出前快速估算体积（基于现有文件大小，不做二次压缩模拟） */
export async function estimateZipExportSize(payload: {
  version: number;
  exportedAt: string;
  items: Item[];
  containers: unknown[];
  events: unknown[];
  batches: unknown[];
  categories: unknown[];
  expiryWindowDays: number;
  lowStockThreshold: number;
  dustDays: number;
  correctionRules: unknown[];
}): Promise<ZipExportEstimate> {
  const fileUris = new Set<string>();
  for (const it of payload.items) {
    const uri = it.image_path?.trim();
    if (!uri) continue;
    if (!uri.startsWith("file://")) continue;
    fileUris.add(uri);
  }

  let imageBytes = 0;
  let missingImageCount = 0;
  for (const uri of fileUris) {
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) {
        missingImageCount += 1;
        continue;
      }
      imageBytes += Number((info as { size?: number }).size ?? 0);
    } catch {
      missingImageCount += 1;
    }
  }

  const jsonBytes = toBytesJson({
    ...payload,
    exportKind: "tingstash-zip",
    version: Math.max(payload.version, 3),
  });
  const totalBytes = jsonBytes + imageBytes;
  return {
    imageCount: fileUris.size,
    missingImageCount,
    jsonBytes,
    imageBytes,
    totalBytes,
  };
}

/** 估算原图与压缩版 ZIP 体积（压缩版会逐图按参数重编码后统计） */
export async function estimateZipExportSizeDual(
  payload: {
    version: number;
    exportedAt: string;
    items: Item[];
    containers: unknown[];
    events: unknown[];
    batches: unknown[];
    categories: unknown[];
    expiryWindowDays: number;
    lowStockThreshold: number;
    dustDays: number;
    correctionRules: unknown[];
  },
  compress: ZipCompressOptions
): Promise<ZipExportDualEstimate> {
  const original = await estimateZipExportSize(payload);
  const fileUris = new Set<string>();
  for (const it of payload.items) {
    const uri = it.image_path?.trim();
    if (!uri) continue;
    if (!uri.startsWith("file://")) continue;
    fileUris.add(uri);
  }
  let compressedImageBytes = 0;
  for (const uri of fileUris) {
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) continue;
      const manipulated = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { width: Math.max(320, Math.round(compress.maxWidth)) } }],
        {
          compress: Math.max(0.1, Math.min(1, compress.quality)),
          format: ImageManipulator.SaveFormat.JPEG,
        }
      );
      const cInfo = await FileSystem.getInfoAsync(manipulated.uri);
      compressedImageBytes += Number((cInfo as { size?: number }).size ?? 0);
    } catch {
      /* skip broken */
    }
  }
  const compressed: ZipExportEstimate = {
    ...original,
    imageBytes: compressedImageBytes,
    totalBytes: original.jsonBytes + compressedImageBytes,
  };
  return { original, compressed };
}

/** 导出 ZIP：JSON + media/* 内嵌图片，items.image_path 改写为 zip 内相对路径 */
export async function exportDatabaseZip(payload: {
  version: number;
  exportedAt: string;
  items: Item[];
  containers: unknown[];
  events: unknown[];
  batches: unknown[];
  categories: unknown[];
  expiryWindowDays: number;
  lowStockThreshold: number;
  dustDays: number;
  correctionRules: unknown[];
}): Promise<string> {
  return exportDatabaseZipInternal(payload, null);
}

/** 导出 ZIP（压缩图片版）：先统一缩放 + 有损压缩，再写入 zip */
export async function exportDatabaseZipCompressed(
  payload: {
    version: number;
    exportedAt: string;
    items: Item[];
    containers: unknown[];
    events: unknown[];
    batches: unknown[];
    categories: unknown[];
    expiryWindowDays: number;
    lowStockThreshold: number;
    dustDays: number;
    correctionRules: unknown[];
  },
  options: ZipCompressOptions
): Promise<string> {
  return exportDatabaseZipInternal(payload, options);
}

async function exportDatabaseZipInternal(
  payload: {
    version: number;
    exportedAt: string;
    items: Item[];
    containers: unknown[];
    events: unknown[];
    batches: unknown[];
    categories: unknown[];
    expiryWindowDays: number;
    lowStockThreshold: number;
    dustDays: number;
    correctionRules: unknown[];
  },
  compress: ZipCompressOptions | null
): Promise<string> {
  const zip = new JSZip();
  const uriToZipPath = new Map<string, string>();
  let mediaIdx = 0;

  const mapFileUri = (uri: string | null | undefined): string | null => {
    if (!uri?.trim()) return null;
    const u = uri.trim();
    if (!u.startsWith("file://")) return u;
    if (uriToZipPath.has(u)) return uriToZipPath.get(u)!;
    const internal = `media/img_${mediaIdx++}${extFromUri(u)}`;
    uriToZipPath.set(u, internal);
    return internal;
  };

  const itemsOut = payload.items.map((it) => ({
    ...it,
    image_path: mapFileUri(it.image_path ?? null),
  }));

  const exportBody = {
    ...payload,
    exportKind: "tingstash-zip" as const,
    version: Math.max(payload.version, 3),
    items: itemsOut,
  };

  zip.file(JSON_NAME, JSON.stringify(exportBody, null, 2));

  for (const [uri, internalPath] of uriToZipPath) {
    try {
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists) continue;
      let b64: string;
      if (compress) {
        const manipulated = await ImageManipulator.manipulateAsync(
          uri,
          [{ resize: { width: Math.max(320, Math.round(compress.maxWidth)) } }],
          {
            compress: Math.max(0.1, Math.min(1, compress.quality)),
            format: ImageManipulator.SaveFormat.JPEG,
          }
        );
        b64 = await FileSystem.readAsStringAsync(manipulated.uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      } else {
        b64 = await FileSystem.readAsStringAsync(uri, {
          encoding: FileSystem.EncodingType.Base64,
        });
      }
      zip.file(internalPath, b64, { base64: true });
    } catch {
      /* skip missing */
    }
  }

  const outBase64 = await zip.generateAsync({ type: "base64", compression: "DEFLATE" });
  const path = `${FileSystem.documentDirectory}tingstash-backup.zip`;
  await FileSystem.writeAsStringAsync(path, outBase64, { encoding: FileSystem.EncodingType.Base64 });
  return path;
}

export type ParsedZipImport = {
  items: Item[];
  containers: Container[];
  events: EventLog[];
  batches?: Batch[];
  categories?: Category[];
  expiryWindowDays?: number | null;
  lowStockThreshold?: number | null;
  dustDays?: number | null;
  correctionRules?: Array<{
    rule_type: string;
    source_text: string;
    target_text: string;
    updated_at: string;
  }>;
};

/** 从 ZIP 解析出可交给 importSnapshot 的 payload（图片解压到 documentDirectory） */
function findJsonEntry(zip: JSZip) {
  const direct = zip.file(JSON_NAME);
  if (direct) return direct;
  for (const name of Object.keys(zip.files)) {
    if (zip.files[name].dir) continue;
    if (name.toLowerCase().endsWith(".json")) return zip.file(name);
  }
  return null;
}

export async function parseImportZipFromBase64(zipBase64: string): Promise<ParsedZipImport> {
  const zip = await JSZip.loadAsync(zipBase64, { base64: true });
  const jsonEntry = findJsonEntry(zip);
  if (!jsonEntry) throw new Error("ZIP 内未找到 tingstash-backup.json");
  const raw = await jsonEntry.async("string");
  const parsed = JSON.parse(raw) as ParsedZipImport & { exportKind?: string; items: Item[] };

  if (!parsed?.items || !parsed?.containers || !parsed?.events) {
    throw new Error("备份 JSON 结构无效");
  }

  const baseDir = `${FileSystem.documentDirectory}tingstash_restore_media/`;
  await FileSystem.makeDirectoryAsync(baseDir, { intermediates: true }).catch(() => undefined);

  const itemsFixed: Item[] = [];
  for (const it of parsed.items) {
    const next = { ...it };
    const p = next.image_path?.trim();
    if (p && p.startsWith("media/")) {
      const entry = zip.file(p);
      if (entry) {
        const b64 = await entry.async("base64");
        const safeName = p.replace(/[\\/]/g, "_");
        const outPath = `${baseDir}${safeName}`;
        await FileSystem.writeAsStringAsync(outPath, b64, { encoding: FileSystem.EncodingType.Base64 });
        next.image_path = outPath;
      }
    }
    itemsFixed.push(next);
  }

  return {
    items: itemsFixed,
    containers: parsed.containers,
    events: parsed.events,
    batches: parsed.batches,
    categories: parsed.categories,
    expiryWindowDays: parsed.expiryWindowDays ?? null,
    lowStockThreshold: parsed.lowStockThreshold ?? null,
    dustDays: parsed.dustDays ?? null,
    correctionRules: parsed.correctionRules,
  };
}
