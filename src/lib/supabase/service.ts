/**
 * ⚠ לקוח שירות: עוקף RLS. למשימות מתוזמנות בלבד.
 *
 * הלקוח הזה משתמש במפתח הסודי ורואה את כל המסד, בלי קשר למשתמש.
 * מותר לייבא אותו רק מתוך src/app/api/cron (הצינור הלילי וכדומה).
 * אסור לייבא אותו ממסכים, מ-queries.ts או מ-actions.ts: שם משתמשים ב-server.ts,
 * שפועל בזהות המשתמש. כלל ESLint חוסם ייבוא מכל מקום אחר.
 *
 * זה הקובץ היחיד בריפו שנוגע במפתח הסודי (ARCHITECTURE סעיף 5.4).
 */
import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";

export function createServiceSupabase(): SupabaseClient {
  const env = getServerEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
