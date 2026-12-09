/**
 * רענון ה-session בתוך proxy.ts. מחזיר את ה-claims המאומתים (או null)
 * ואת התגובה שנושאת את ה-cookies המעודכנים.
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";

export type SessionCheck = {
  /** מזהה המשתמש מתוך JWT שאומת, או null כשאין session תקף. */
  userId: string | null;
  response: NextResponse;
};

export async function refreshSession(request: NextRequest): Promise<SessionCheck> {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
          for (const [key, value] of Object.entries(headers ?? {})) {
            response.headers.set(key, value);
          }
        },
      },
    },
  );

  // getClaims מאמת את חתימת ה-JWT (ולא רק קורא את ה-cookie), ומרענן אותו אם פג.
  let userId: string | null = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (!error && data?.claims?.sub) userId = data.claims.sub;
  } catch {
    // כישלון באימות חוסם, לא פותח.
    userId = null;
  }

  return { userId, response };
}
