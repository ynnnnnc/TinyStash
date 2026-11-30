import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const URL_KEY = "supabase_url";
const ANON_KEY = "supabase_anon_key";

type KeyValueStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  deleteItem: (key: string) => Promise<void>;
};

// Web 端使用 localStorage 作为后备
const webStorage = {
  getItem: (key: string) => {
    try {
      return Promise.resolve(localStorage?.getItem(key) ?? null);
    } catch (e) {
      console.warn("localStorage getItem failed:", e);
      return Promise.resolve(null);
    }
  },
  setItem: (key: string, value: string) => {
    try {
      localStorage?.setItem(key, value);
      return Promise.resolve();
    } catch (e) {
      console.warn("localStorage setItem failed:", e);
      return Promise.resolve();
    }
  },
  deleteItem: (key: string) => {
    try {
      localStorage?.removeItem(key);
      return Promise.resolve();
    } catch (e) {
      console.warn("localStorage deleteItem failed:", e);
      return Promise.resolve();
    }
  },
};

const nativeStorage: KeyValueStorage = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItem: (key) => SecureStore.deleteItemAsync(key),
};

function getConfigStorage(): KeyValueStorage {
  return Platform.OS === "web" ? webStorage : nativeStorage;
}

export type SupabaseConfig = {
  url: string;
  anonKey: string;
};

export async function getSupabaseConfig(): Promise<SupabaseConfig | null> {
  const storage = getConfigStorage();
  const [url, anonKey] = await Promise.all([
    storage.getItem(URL_KEY),
    storage.getItem(ANON_KEY),
  ]);
  if (!url?.trim() || !anonKey?.trim()) return null;
  return { url: url.trim(), anonKey: anonKey.trim() };
}

export async function setSupabaseConfig(input: SupabaseConfig): Promise<void> {
  const storage = getConfigStorage();
  await Promise.all([
    storage.setItem(URL_KEY, input.url.trim()),
    storage.setItem(ANON_KEY, input.anonKey.trim()),
  ]);
}

export async function clearSupabaseConfig(): Promise<void> {
  const storage = getConfigStorage();
  await Promise.all([
    storage.deleteItem(URL_KEY),
    storage.deleteItem(ANON_KEY),
  ]);
}

