/**
 * IMEI: מספר המכשיר שהסוכן מקליד ברישום מכירת סלקום.
 *
 * הכללים:
 * - 15 ספרות בדיוק, והאחרונה היא ספרת ביקורת לפי אלגוריתם Luhn (תקן 3GPP TS 23.003).
 *   המערכת הישנה קיבלה כל רצף של 14 או 15 ספרות בלי בדיקה (app/api/cellcom-sale, sale/actions.ts),
 *   ולכן טעות הקלדה נכנסה כמכירה. כאן טעות בספרה אחת נתפסת לפני השמירה.
 * - רווחים, מקפים ולוכסנים שהסוכן הקליד או שהודבקו מהקופסה מוסרים לפני הבדיקה.
 * - אותה ספרה 15 פעמים (למשל אפסים) נדחית, גם אם היא עוברת את הבדיקה החשבונית. בחירה שלנו.
 * - המסד מאפשר גם 14 ספרות (עסקאות ישנות שהועברו); מכירה חדשה חייבת 15.
 */

export const IMEI_LENGTH = 15;

/** משאיר ספרות בלבד, אחרי הסרת מפרידים מקובלים. תו אחר נשאר, כדי שהבדיקה תיכשל עליו. */
export function cleanImei(raw: string): string {
  return raw.replace(/[\s\-/.]/g, "");
}

/** בדיקת Luhn על רצף ספרות. */
export function passesLuhn(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

export type ImeiCheck =
  | { ok: true; imei: string }
  | { ok: false; reason: "empty" | "not_digits" | "length" | "checksum"; message: string };

/** בודק IMEI ומחזיר אותו נקי, או הסבר בעברית למה הוא לא תקין. */
export function checkImei(raw: string): ImeiCheck {
  const imei = cleanImei(raw ?? "");
  if (imei === "") return { ok: false, reason: "empty", message: "חסר מספר IMEI" };
  if (!/^\d+$/.test(imei)) return { ok: false, reason: "not_digits", message: "ב-IMEI יש ספרות בלבד" };
  if (imei.length !== IMEI_LENGTH) {
    return {
      ok: false,
      reason: "length",
      message: `ב-IMEI יש 15 ספרות. הוקלדו ${imei.length}`,
    };
  }
  if (/^(\d)\1+$/.test(imei)) {
    return { ok: false, reason: "checksum", message: "זה לא מספר IMEI של מכשיר. המספר מופיע על הקופסה או בהקשת *#06#" };
  }
  if (!passesLuhn(imei)) {
    return { ok: false, reason: "checksum", message: "אחת הספרות ב-IMEI שגויה. כדאי לבדוק שוב מול המכשיר" };
  }
  return { ok: true, imei };
}

/** ארבע הספרות האחרונות, לתצוגה קצרה ברשימה. */
export function imeiTail(imei: string | null): string | null {
  return imei ? imei.slice(-4) : null;
}
