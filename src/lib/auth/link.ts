/**
 * קישורי האימייל של Supabase Auth: הזמנה ואיפוס סיסמה.
 *
 * הקישור מגיע ל-CONFIRM_PATH עם token_hash ו-type. הנתיב מאמת אותו מול Supabase,
 * מקבל session, ומפנה ל-SET_PASSWORD_PATH. שם קובעים סיסמה.
 *
 * "הגיע דרך קישור" נקבע לפי ה-JWT עצמו, ולא לפי cookie שהאתר כותב: Supabase רושם
 * בכל session באיזו שיטה הוא נפתח (amr) ומתי, וחותם על זה. session שנפתח בסיסמה
 * אינו נושא את השיטה הזאת, ואי אפשר להוסיף אותה מהדפדפן.
 *
 * הקובץ טהור (בלי שרת ובלי React), כדי ש-proxy.ts והבדיקות ייבאו ממנו.
 */

/** הנתיב היחיד מלבד ‎/login שנפתח בלי session. הוא לא מציג דבר: רק מאמת ומפנה. */
export const CONFIRM_PATH = "/auth/confirm";
export const SET_PASSWORD_PATH = "/set-password";

/** סוגי הקישור שמתקבלים. כל סוג אחר (magiclink, signup, email_change) נדחה. */
export const LINK_TYPES = ["invite", "recovery"] as const;
export type LinkType = (typeof LINK_TYPES)[number];

export function isLinkType(value: unknown): value is LinkType {
  return typeof value === "string" && (LINK_TYPES as readonly string[]).includes(value);
}

// Supabase שולח גיבוב באותיות, ספרות, מקף וקו תחתון. הבדיקה רק חוסמת קלט שאינו כזה
// לפני שהוא נשלח הלאה; מי שקובע אם האסימון תקף הוא Supabase.
const TOKEN_HASH = /^[A-Za-z0-9_-]{16,256}$/;

export function isTokenHash(value: unknown): value is string {
  return typeof value === "string" && TOKEN_HASH.test(value);
}

/**
 * השיטות ש-Supabase רושם ב-amr ל-session שנפתח מקישור או מקוד באימייל.
 * verifyOtp רושם "otp" גם להזמנה וגם לאיפוס; "recovery" ו-"invite" נרשמים בנתיב
 * האימות הישן (קישור ישיר לשרת Supabase) ונשארים כאן למקרה שהוא ישמש.
 */
export const LINK_SESSION_METHODS: readonly string[] = ["otp", "recovery", "invite"];

/** כמה זמן אחרי פתיחת הקישור עוד אפשר לקבוע סיסמה. אחר כך צריך קישור חדש. */
export const LINK_SESSION_MAX_AGE_SECONDS = 30 * 60;

/** סטייה מותרת בין שעון השרת שלנו לשעון של Supabase. */
const CLOCK_SKEW_SECONDS = 60;

/**
 * האם ה-session נפתח מקישור באימייל בחצי השעה האחרונה, לפי ה-amr שב-JWT המאומת.
 * כל צורה אחרת של amr (חסר, רשימת מחרוזות בלי זמנים, זמן לא תקין) נדחית.
 */
export function isRecentLinkSession(amr: unknown, nowSeconds: number): boolean {
  if (!Array.isArray(amr)) return false;
  return amr.some((entry: unknown) => {
    if (typeof entry !== "object" || entry === null) return false;
    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown };
    if (typeof method !== "string" || !LINK_SESSION_METHODS.includes(method)) return false;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp)) return false;
    const age = nowSeconds - timestamp;
    return age >= -CLOCK_SKEW_SECONDS && age <= LINK_SESSION_MAX_AGE_SECONDS;
  });
}

/** הערך היחיד שמסך האימות הדו-שלבי מקבל ב-‎?next: חזרה לקביעת הסיסמה. */
export const MFA_NEXT_SET_PASSWORD = "set-password";

/** ההודעה במסך הכניסה כשקישור נדחה: ‎/login?notice=link. הטקסט קבוע, לא מהכתובת. */
export const LOGIN_NOTICE_PARAM = "notice";
export const LOGIN_NOTICE_LINK = "link";
