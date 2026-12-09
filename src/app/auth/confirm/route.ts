/**
 * מקבל את הקישור מאימייל ההזמנה או האיפוס של Supabase Auth:
 *
 *   /auth/confirm?token_hash=...&type=invite     (או type=recovery)
 *
 * מאמת את האסימון מול Supabase בלקוח השרת, כך שה-session נכתב ל-cookies, ומפנה
 * למסך קביעת הסיסמה. זה הנתיב היחיד מלבד ‎/login שפתוח בלי session (proxy.ts).
 *
 * כללים:
 * - רק invite ו-recovery. כל סוג אחר נדחה בלי לפנות ל-Supabase.
 * - היעד קבוע. פרמטר next או redirect_to בכתובת לא נקרא בכלל, ולכן אין לאן להפנות החוצה.
 * - כל כישלון (חסר, פג, כבר נוצל, סוג שגוי, תקלה) מקבל אותה הפניה ואותה הודעה.
 * - האסימון לא נכתב ליומן ולא מופיע בכתובת שאליה מפנים.
 */
import { NextResponse, type NextRequest } from "next/server";
import {
  LOGIN_NOTICE_LINK,
  LOGIN_NOTICE_PARAM,
  SET_PASSWORD_PATH,
  isLinkType,
  isTokenHash,
} from "@/lib/auth/link";
import { createServerSupabase } from "@/lib/supabase/server";

const LOGIN_PATH = "/login";

function redirectTo(request: NextRequest, pathname: string, search = ""): NextResponse {
  // אותו מקור של הבקשה, נתיב קבוע, ובלי שום דבר מהכתובת המקורית.
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = search;
  url.hash = "";
  const response = NextResponse.redirect(url, 303);
  response.headers.set("Cache-Control", "private, no-store");
  // הכתובת של הבקשה הזאת נושאת את האסימון. שלא תישלח הלאה כ-Referer, גם לא בתוך האתר.
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}

const rejected = (request: NextRequest) =>
  redirectTo(request, LOGIN_PATH, `?${LOGIN_NOTICE_PARAM}=${LOGIN_NOTICE_LINK}`);

export async function GET(request: NextRequest): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const type = params.get("type");
  const tokenHash = params.get("token_hash");

  if (!isLinkType(type) || !isTokenHash(tokenHash)) return rejected(request);

  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error || !data?.session) return rejected(request);
  } catch {
    return rejected(request);
  }

  return redirectTo(request, SET_PASSWORD_PATH);
}
