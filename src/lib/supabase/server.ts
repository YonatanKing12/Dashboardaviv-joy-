/**
 * לקוח Supabase לשרת, בזהות המשתמש המחובר (דרך cookies).
 * זה הלקוח של queries.ts ושל actions.ts. הוא כפוף ל-RLS: המסד מחזיר
 * רק מה שהמשתמש הזה רשאי לראות.
 */
import "server-only";

import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";

export async function createServerSupabase(): Promise<SupabaseClient> {
  const cookieStore = await cookies();

  return createServerClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // ב-Server Component אי אפשר לכתוב cookies. זה תקין:
            // proxy.ts מרענן את ה-session בכל בקשה וכותב אותן שם.
          }
        },
      },
    },
  );
}
