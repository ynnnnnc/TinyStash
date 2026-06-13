import * as SecureStore from "expo-secure-store";

const URL_KEY = "supabase_url";
const ANON_KEY = "supabase_anon_key";

export type SupabaseConfig = {
  url: string;
  anonKey: string;
};

export async function getSupabaseConfig(): Promise<SupabaseConfig | null> {
  const [url, anonKey] = await Promise.all([
    SecureStore.getItemAsync(URL_KEY),
    SecureStore.getItemAsync(ANON_KEY),
  ]);
  if (!url?.trim() || !anonKey?.trim()) return null;
  return { url: url.trim(), anonKey: anonKey.trim() };
}

export async function setSupabaseConfig(input: SupabaseConfig): Promise<void> {
  await Promise.all([
    SecureStore.setItemAsync(URL_KEY, input.url.trim()),
    SecureStore.setItemAsync(ANON_KEY, input.anonKey.trim()),
  ]);
}

export async function clearSupabaseConfig(): Promise<void> {
  await Promise.all([
    SecureStore.deleteItemAsync(URL_KEY),
    SecureStore.deleteItemAsync(ANON_KEY),
  ]);
}

