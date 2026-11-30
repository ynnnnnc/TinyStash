import { createClient } from "@supabase/supabase-js";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getSupabaseConfig } from "./supabaseConfig";

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type CloudDatabase = {
  public: {
    Tables: {
      tingstash_snapshots: {
        Row: { id: string; user_id: string; created_at: string; payload: Json };
        Insert: { id?: string; user_id: string; created_at?: string; payload: Json };
        Update: { id?: string; user_id?: string; created_at?: string; payload?: Json };
        Relationships: [];
      };
      barcode_pool: {
        Row: {
          barcode: string;
          name: string | null;
          category_hint: string | null;
          unit_hint: string | null;
          confidence: number | null;
          hit_count: number;
          source: string | null;
          last_verified_at: string | null;
          updated_at: string;
        };
        Insert: {
          barcode: string;
          name?: string | null;
          category_hint?: string | null;
          unit_hint?: string | null;
          confidence?: number | null;
          hit_count?: number;
          source?: string | null;
          last_verified_at?: string | null;
          updated_at?: string;
        };
        Update: Partial<CloudDatabase["public"]["Tables"]["barcode_pool"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

type StorageLike = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

const secureStoreAdapter: StorageLike = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

type SupabaseClient = ReturnType<typeof createClient<CloudDatabase>>;
let cachedClient: SupabaseClient | null = null;
let cachedConfigKey: string | null = null;

export async function getSupabaseClient() {
  const cfg = await getSupabaseConfig();
  if (!cfg) return null;
  const configKey = `${cfg.url}\n${cfg.anonKey}`;
  if (cachedClient && cachedConfigKey === configKey) return cachedClient;
  cachedClient = createClient<CloudDatabase>(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storage: secureStoreAdapter,
    },
  });
  cachedConfigKey = configKey;
  return cachedClient;
}

