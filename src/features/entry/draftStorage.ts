import AsyncStorage from "@react-native-async-storage/async-storage";

const ENTRY_DRAFT_KEY = "entry_manual_form_cache";

export type EntryDraft = Record<string, unknown>;

export async function saveEntryDraft(draft: EntryDraft): Promise<void> {
  await AsyncStorage.setItem(ENTRY_DRAFT_KEY, JSON.stringify(draft));
}

export async function loadEntryDraft<T extends EntryDraft = EntryDraft>(): Promise<T | null> {
  const raw = await AsyncStorage.getItem(ENTRY_DRAFT_KEY);
  if (!raw) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as T
      : null;
  } catch {
    await AsyncStorage.removeItem(ENTRY_DRAFT_KEY);
    return null;
  }
}

export async function clearEntryDraft(): Promise<void> {
  await AsyncStorage.removeItem(ENTRY_DRAFT_KEY);
}
