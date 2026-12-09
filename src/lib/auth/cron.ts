/**
 * בדיקת הסוד של המשימות המתוזמנות (ARCHITECTURE סעיף 5.4).
 *
 * Vercel Cron שולח `Authorization: Bearer <CRON_SECRET>`.
 * הכלל: בלי סוד מוגדר, כל בקשה נכשלת. אין מצב "פתוח כי לא הוגדר".
 */
import { createHash, timingSafeEqual } from "node:crypto";

export const CRON_PATH_PREFIX = "/api/cron";

export function isCronPath(pathname: string): boolean {
  return pathname === CRON_PATH_PREFIX || pathname.startsWith(`${CRON_PATH_PREFIX}/`);
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * משווה את כותרת ה-Authorization לסוד, בזמן קבוע.
 * שני הצדדים עוברים SHA-256 לפני ההשוואה, כך שגם אורך הסוד לא דולף.
 */
export function isValidCronAuthorization(
  authorizationHeader: string | null | undefined,
  expectedSecret: string | null | undefined,
): boolean {
  const secret = expectedSecret?.trim();
  if (!secret) return false;
  if (!authorizationHeader) return false;

  const prefix = "Bearer ";
  const provided = authorizationHeader.startsWith(prefix) ? authorizationHeader.slice(prefix.length) : "";
  // משווים תמיד, גם כשהכותרת פגומה, כדי שזמן התגובה לא יסגיר את הסיבה.
  const equal = timingSafeEqual(digest(provided), digest(secret));
  return equal && provided.length > 0;
}
