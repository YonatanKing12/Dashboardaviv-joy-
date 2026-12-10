/**
 * למה אין המלצות העברה, כשאין. הסדר הוא סדר התיקון: בלי מלאי אין ממה לחשב; בלי מחסנים
 * מסווגים אין בין מי להעביר; בלי מינימום ומקסימום אין לפי מה; בלי מחסן מרכזי אין מאיפה.
 * רק אחרי כל אלה "אין מה להעביר היום" הוא תשובה אמיתית.
 */
export type EmptyReason = "no-stock" | "no-stores" | "no-defaults" | "no-central" | "nothing-to-move";

export function transfersEmptyReason(input: {
  /** תאריך תמונת המלאי, או null כשעוד לא נטען מלאי. */
  stockDate: string | null;
  /** האם יש לפחות מחסן אחד שמשתתף בהעברות (סניף, מחסן של סניף או מחסן מרכזי). */
  hasParticipating: boolean;
  hasDefaults: boolean;
  hasCentral: boolean;
}): EmptyReason {
  if (!input.stockDate) return "no-stock";
  if (!input.hasParticipating) return "no-stores";
  if (!input.hasDefaults) return "no-defaults";
  if (!input.hasCentral) return "no-central";
  return "nothing-to-move";
}
