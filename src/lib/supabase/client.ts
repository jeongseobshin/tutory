"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "./database.types";
import { supabaseAnonKey, supabaseUrl } from "./env";

let cached: ReturnType<typeof createBrowserClient<Database>> | null = null;

/** Browser-side client. Reused so realtime channels share one socket. */
export function createClient() {
  cached ??= createBrowserClient<Database>(supabaseUrl(), supabaseAnonKey());
  return cached;
}
