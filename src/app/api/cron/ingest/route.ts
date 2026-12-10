/**
 * הצינור הלילי: FTP של קומקס → raw → core → mart (ARCHITECTURE סעיף 6.2).
 *
 * אימות: ה-proxy חוסם כל ‎/api/cron בלי `Authorization: Bearer <CRON_SECRET>`
 * (src/proxy.ts). הנתיב בודק את אותו סוד שוב בעצמו, כך שגם אם ה-matcher של ה-proxy
 * ישתנה, הנתיב לא נפתח. אין כאן שום מסלול בלי הסוד.
 *
 * תזמון (vercel.json): ‎0 21 * * *‎, לפי UTC, כי Vercel Cron עובד רק ב-UTC.
 * זה 23:00 בישראל בחורף ו-00:00 בקיץ. בהזמנת העבודה מול קומקס הייצוא נקבע ל-22:00,
 * ובפועל הקבצים נצפו עולים בסביבות 20:15 UTC (22:15 בחורף; DASHBOARD_AUTO_SFTP_PLAN_V2
 * סעיף 3.3). הריצה מתחילה אחרי הייצוא בשתי העונות. בקיץ היא נופלת בחצות בישראל,
 * ו"היום" עלול להיות כבר היום הבא; זה לא מפריע, כי כל ריצה בודקת גם את שלושת הימים
 * הקודמים ואוספת כל קובץ שנמצא בשרת ועוד לא נאסף.
 *
 * זה המקום היחיד שיוצר את לקוח השירות לצינור. הוא מועבר כפרמטר לקוד שב-src/ingest,
 * שאינו מייבא אותו בעצמו (כלל ESLint).
 */
import { NextResponse, type NextRequest } from "next/server";
import { isValidCronAuthorization } from "@/lib/auth/cron";
import { EnvError, getFtpEnv, getServerEnv } from "@/lib/env";
import { createServiceSupabase } from "@/lib/supabase/service";
import { israelDate } from "@/ingest/dates";
import { createSupabaseIngestDb } from "@/ingest/db/supabase";
import { connectSftp } from "@/ingest/ftp/sftp";
import { parseIngestRequest } from "@/ingest/request";
import { runIngest } from "@/ingest/run";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** שניות. התזמור מפסיק להתחיל עבודה חדשה אחרי 200 שניות (DEFAULT_BUDGET_MS) כדי לסיים מסודר. */
export const maxDuration = 300;

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: unknown, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isValidCronAuthorization(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return json({ error: "unauthorized" }, 401);
  }

  const today = israelDate(new Date());
  const parsed = parseIngestRequest(request.nextUrl.searchParams, today);
  if (!parsed.ok) return json({ error: parsed.message }, 400);

  try {
    getServerEnv();
    const ftpEnv = getFtpEnv();
    const db = createSupabaseIngestDb(createServiceSupabase());

    const summary = await runIngest(
      {
        db,
        connectFtp: () =>
          connectSftp({
            host: ftpEnv.COMAX_SFTP_HOST,
            port: ftpEnv.COMAX_SFTP_PORT,
            username: ftpEnv.COMAX_SFTP_USER,
            password: ftpEnv.COMAX_SFTP_PASSWORD,
            hostFingerprint: ftpEnv.COMAX_SFTP_HOST_FINGERPRINT,
          }),
      },
      { trigger: parsed.trigger, today, range: parsed.range },
    );

    const status = summary.status === "failed" ? 500 : summary.status === "busy" ? 409 : 200;
    return json(summary, status);
  } catch (error) {
    // EnvError מפרט שמות של משתנים חסרים, בלי ערכים. כל שגיאה אחרת נרשמת ביומן
    // השרת, והתשובה נשארת כללית.
    if (error instanceof EnvError) return json({ status: "failed", error: error.message }, 500);
    console.error("[cron/ingest] הריצה נפלה לפני שנרשמה", error);
    return json({ status: "failed", error: "הריצה נפלה לפני שנרשמה. הפרטים ביומן השרת." }, 500);
  }
}
