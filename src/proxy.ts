/**
 * שכבת הגנה 1 מתוך 3 (ARCHITECTURE סעיף 5.3).
 *
 * בלי session תקף, כל נתיב מפנה ל-/login. אין חריגים לפי סיומת קובץ.
 * הדבר היחיד שלא עובר כאן הוא /_next/static: קובצי ה-JS וה-CSS שהבנייה מייצרת,
 * שבלעדיהם מסך הכניסה עצמו לא נטען. אין שם נתונים.
 *
 * ‎/auth/confirm פתוח גם הוא: זה הנתיב שמקבל את קישור ההזמנה או האיפוס מהאימייל,
 * ומי שלוחץ עליו עוד לא מחובר. הוא לא מציג דבר ולא קורא נתונים: מאמת את האסימון מול
 * Supabase ומפנה. ההתאמה מדויקת לנתיב הזה בלבד. ‎/set-password כבר דורש session.
 *
 * ‎/api/cron לא נבדק מול session אלא מול CRON_SECRET, ונכשל ב-401 גם כשהסוד לא מוגדר.
 *
 * ה-proxy בודק רק "מחובר או לא". מי רשאי לראות מה נבדק בכל עמוד ובכל
 * פעולת שרת (requireModule / requireRole), ושוב במסד (RLS).
 */
import { NextResponse, type NextRequest } from "next/server";
import { isCronPath, isValidCronAuthorization } from "@/lib/auth/cron";
import { CONFIRM_PATH } from "@/lib/auth/link";
import { refreshSession } from "@/lib/supabase/proxy";

const LOGIN_PATH = "/login";

function redirectTo(path: string, request: NextRequest, carryCookiesFrom: NextResponse): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = path;
  url.search = "";
  const redirect = NextResponse.redirect(url);
  for (const cookie of carryCookiesFrom.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (isCronPath(pathname)) {
    const ok = isValidCronAuthorization(request.headers.get("authorization"), process.env.CRON_SECRET);
    if (!ok) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.next({ request });
  }

  // קטלוג הרכיבים לבדיקת העיצוב. קיים רק בהרצת פיתוח מקומית;
  // בבנייה לפרודקשן התנאי הוא קבוע false והעמודים עצמם מחזירים 404.
  // באותו מצב עוברים גם נתיבי ‎/_next של שרת הפיתוח (רענון חם), שאינם קיימים בפרודקשן.
  if (
    process.env.NODE_ENV === "development" &&
    (pathname === "/dev" || pathname.startsWith("/dev/") || pathname.startsWith("/_next/"))
  ) {
    return NextResponse.next({ request });
  }

  // קישור מהאימייל: עובר בלי session. ה-session הקיים (אם יש) לא מרוענן כאן,
  // כי הנתיב עצמו מחליף אותו ב-session של בעל הקישור.
  if (pathname === CONFIRM_PATH) {
    const passthrough = NextResponse.next({ request });
    passthrough.headers.set("Cache-Control", "private, no-store");
    return passthrough;
  }

  const { userId, response } = await refreshSession(request);

  if (!userId) {
    if (pathname === LOGIN_PATH) return response;
    return redirectTo(LOGIN_PATH, request, response);
  }

  if (pathname === LOGIN_PATH) return redirectTo("/", request, response);

  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export const config = {
  matcher: ["/((?!_next/static/).*)"],
};
