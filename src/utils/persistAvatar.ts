import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";

const DEST_FILE = "user-avatar.jpg";

/**
 * 将相册选图压缩后持久化：原生为 documentDirectory 路径；Web 为 data URL。
 * 专用于头像（固定文件名，会被下次头像覆盖）。
 */
export async function persistPickedAvatar(pickerUri: string): Promise<string> {
  const manipulated = await ImageManipulator.manipulateAsync(
    pickerUri,
    [{ resize: { width: 480 } }],
    { compress: 0.82, format: ImageManipulator.SaveFormat.JPEG }
  );
  const uri = manipulated.uri;

  if (Platform.OS === "web") {
    const response = await fetch(uri);
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  const base = FileSystem.documentDirectory ?? "";
  const dest = `${base}${DEST_FILE}`;
  await FileSystem.copyAsync({ from: uri, to: dest });
  return dest;
}

/**
 * 将物品实物图（来自 captureRef 临时路径或相册 URI）持久化到 documentDirectory。
 * 每次生成唯一文件名，避免覆盖其他物品图片。
 * Web 端直接返回原 URI（data URL 或 blob URL）。
 */
export async function persistItemImage(tmpUri: string): Promise<string> {
  if (Platform.OS === "web") {
    // Web 端：captureRef 返回 data URL，直接可用
    if (tmpUri.startsWith("data:") || tmpUri.startsWith("blob:")) return tmpUri;
    const response = await fetch(tmpUri);
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  const base = FileSystem.documentDirectory ?? "";
  // 用时间戳生成唯一文件名，避免多个物品图片互相覆盖
  const fileName = `item-img-${Date.now()}.jpg`;
  const dest = `${base}${fileName}`;
  await FileSystem.copyAsync({ from: tmpUri, to: dest });
  return dest;
}

export async function deletePersistedAvatarFile(avatar_path: string | null): Promise<void> {
  if (!avatar_path || avatar_path.startsWith("data:")) return;
  try {
    await FileSystem.deleteAsync(avatar_path, { idempotent: true });
  } catch {
    /* ignore */
  }
}

/**
 * 删除物品图片文件（处理物品或更换图片时清理旧文件）。
 */
export async function deletePersistedItemImage(image_path: string | null): Promise<void> {
  if (!image_path || image_path.startsWith("data:") || image_path.startsWith("blob:")) return;
  // 只删除存在 documentDirectory 中的文件，避免误删系统文件
  const base = FileSystem.documentDirectory ?? "";
  if (!image_path.startsWith(base)) return;
  try {
    await FileSystem.deleteAsync(image_path, { idempotent: true });
  } catch {
    /* ignore */
  }
}
