/**
 * לקוח Supabase לדפדפן. פועל בזהות המשתמש המחובר, עם המפתח הציבורי בלבד.
 * מה שהמשתמש רואה נקבע ב-RLS. רוב המסכים לא צריכים את הלקוח הזה:
 * קריאות וכתיבות עוברות בשרת (queries.ts, actions.ts).
 */
"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";

let client: SupabaseClient | undefined;

export function getBrowserSupabase(): SupabaseClient {
  client ??= createBrowserClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
  return client;
}
