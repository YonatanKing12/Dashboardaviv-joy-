/**
 * המרת סכומים: המקום היחיד במודול.
 *
 * כללים:
 *   · סכום מגיע מהמסד כמחרוזת או כמספר, לפי הגודל (DATA_MODEL, "הערות למי שכותב שאילתות").
 *     כל שורה עוברת כאן לפני שמחשבים עליה.
 *   · חיבור נעשה באגורות שלמות, כדי ש-0.1 + 0.2 לא ייצא 0.30000000000000004.
 *   · סכום שמגיע מקובץ (קומקס, כרטסת ספק) נקרא כאן: מפריד אלפים, סימן שקל,
 *     מינוס בסוף, וסוגריים כסכום שלילי. מה שלא מספר חוזר כ-null, לא כ-0.
 */

export type RawAmount = string | number | null | undefined;

/** סכום מהמסד למספר. ערך חסר או לא תקין הופך ל-0: עמודות הסכום במסד הן NOT NULL. */
export function toAmount(value: RawAmount): number {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? roundAgorot(n) : 0;
}

/** כמו toAmount, אבל שומר על "אין נתון" במקום להפוך אותו לאפס. */
export function toAmountOrNull(value: RawAmount): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? roundAgorot(n) : null;
}

export function roundAgorot(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** סכום של רשימה, מדויק לאגורה. */
export function sumAmounts(values: Iterable<number>): number {
  let agorot = 0;
  for (const v of values) agorot += Math.round(v * 100);
  return agorot / 100;
}

/**
 * סכום כפי שנכתב בקובץ: "1,234.50", "₪ 1,234", "(250.00)", "250-", "-250".
 * מחזיר null כשהתא ריק או אינו מספר.
 */
export function parseFileAmount(text: string | null | undefined): number | null {
  if (text === null || text === undefined) return null;
  let s = String(text).replace(/[‎‏ \s₪]/g, "").replace(/ש"ח|ש״ח|NIS/gi, "");
  if (s === "") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  // מפריד אלפים: פסיק שאחריו בדיוק שלוש ספרות.
  if (!/^\d{1,3}(,\d{3})*(\.\d+)?$|^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return roundAgorot(negative ? -n : n);
}
