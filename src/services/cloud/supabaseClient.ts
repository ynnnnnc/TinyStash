import { createClient } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { getSupabaseConfig } from "./supabaseConfig";

type StorageLike = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

const secureStoreAdapter: StorageLike = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
};

export async function getSupabaseClient() {
  const cfg = await getSupabaseConfig();
  if (!cfg) return null;
  return createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storage: secureStoreAdapter as any,
    },
  });
}

