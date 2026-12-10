/**
 * קריאה של כל השורות של שאילתה, בלי להיחתך בשקט.
 *
 * PostgREST מחזיר לכל היותר 1,000 שורות לבקשה (max_rows ב-supabase/config.toml), גם כשהקוד
 * ביקש limit גדול יותר, ובלי שגיאה. מסך שמסכם או מסנן את מה שחזר מציג אז מספר חלקי.
 * readAll קורא בדפים עד שהגיע למספר השורות שהמסד עצמו דיווח (count: "exact"), ונכשל
 * בקול בכל מצב שבו אי אפשר להבטיח שהתוצאה שלמה:
 *   - השאילתה לא ביקשה count
 *   - יש יותר שורות מהתקרה שהקורא הגדיר (maxRows)
 *   - דף חזר ריק לפני שהגענו לסך
 * הוא לא מניח שגודל הדף הוא 1,000: מתקדמים לפי מה שחזר בפועל, כך שגם תקרה נמוכה יותר
 * בשרת לא חותכת.
 *
 * השאילתה חייבת להיות ממוינת במיון קבוע וייחודי (למשל לפי המפתח הראשי), אחרת דפים חופפים.
 * הקובץ אינו server-only כדי שאפשר יהיה לבדוק אותו; הוא לא נוגע בלקוח בעצמו.
 */

/** גודל הדף שמבקשים. השרת רשאי להחזיר פחות. */
export const READ_PAGE = 1000;
/** תקרת ברירת המחדל לקריאה אחת. מעליה עוצרים בשגיאה גלויה. */
export const DEFAULT_MAX_ROWS = 20_000;
/** כמה מזהים שולחים בסינון in אחד. רשימה ארוכה מדי עוברת את אורך הכתובת המותר ונכשלת. */
export const ID_CHUNK = 200;

export type PageResult = PromiseLike<{
  data: unknown;
  error: { message: string } | null;
  count?: number | null;
}>;

export type ReadAllOptions = {
  /** כמה שורות המסך מוכן לקבל. יותר מזה: שגיאה, לא חיתוך. */
  maxRows?: number;
};

export class IncompleteReadError extends Error {
  constructor(what: string, reason: string) {
    super(`קריאת ${what} נכשלה: ${reason}`);
    this.name = "IncompleteReadError";
  }
}

/**
 * `page(from, to)` בונה את השאילתה עם `.select(..., { count: "exact" })`, מיון קבוע,
 * ו-`.range(from, to)`.
 */
export async function readAll<Row>(
  what: string,
  page: (from: number, to: number) => PageResult,
  options: ReadAllOptions = {},
): Promise<Row[]> {
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const rows: Row[] = [];
  let total: number | null = null;

  for (;;) {
    const result = await page(rows.length, rows.length + READ_PAGE - 1);
    if (result.error) throw new IncompleteReadError(what, result.error.message);
    if (total === null) {
      if (typeof result.count !== "number") {
        throw new IncompleteReadError(what, "השאילתה לא ביקשה ספירה, ואי אפשר לדעת אם התוצאה שלמה");
      }
      total = result.count;
      if (total > maxRows) {
        throw new IncompleteReadError(what, `${total} שורות, יותר מ-${maxRows} שהמסך יודע לקרוא בבת אחת`);
      }
    }
    const batch = (Array.isArray(result.data) ? result.data : []) as Row[];
    rows.push(...batch);
    if (rows.length >= total) return rows;
    if (batch.length === 0) {
      throw new IncompleteReadError(what, `חזרו ${rows.length} שורות מתוך ${total}`);
    }
  }
}

export function chunkIds<T>(ids: readonly T[], size: number = ID_CHUNK): T[][] {
  const unique = [...new Set(ids)];
  const out: T[][] = [];
  for (let i = 0; i < unique.length; i += size) out.push(unique.slice(i, i + size));
  return out;
}

/**
 * כמו readAll, לשאילתה שמסננת לפי רשימת מזהים (`.in(...)`): הרשימה מחולקת לקבוצות קטנות
 * כדי שהכתובת לא תהיה ארוכה מדי, וכל קבוצה נקראת עד הסוף. התקרה חלה על הסך.
 */
export async function readAllByIds<Row, Id>(
  what: string,
  ids: readonly Id[],
  page: (ids: Id[], from: number, to: number) => PageResult,
  options: ReadAllOptions = {},
): Promise<Row[]> {
  const maxRows = options.maxRows ?? DEFAULT_MAX_ROWS;
  const parts = await Promise.all(
    chunkIds(ids).map((part) => readAll<Row>(what, (from, to) => page(part, from, to), { maxRows })),
  );
  const rows = parts.flat();
  if (rows.length > maxRows) {
    throw new IncompleteReadError(what, `${rows.length} שורות, יותר מ-${maxRows} שהמסך יודע לקרוא בבת אחת`);
  }
  return rows;
}
