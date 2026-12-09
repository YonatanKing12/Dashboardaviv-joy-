/**
 * קישור שם מוטב בקובץ שיקים לספק במערכת.
 *
 * כללים (מיפוי 02 סעיף 3.5; lib/suppliers/normalize.ts בקוד הישן):
 *   · קודם לפי מספר הספק בקומקס, כשהקובץ נותן אותו. זה המזהה היציב.
 *   · אחר כך לפי שם מדויק, ואז לפי שם מנורמל: בלי "בע"מ" ובלי הסיומת "-מלאי" שקומקס מוסיף.
 *   · שם מנורמל ששייך לשני ספקים שונים לא מקושר לאף אחד מהם. במערכת הישנה הראשון ניצח;
 *     כאן לא מנחשים למי שייך שיק.
 *   · שיק בלי ספק מקושר נשמר עם שם המוטב בלבד, ואינו נכנס ליתרה של אף ספק.
 */

export type SupplierRef = { id: number; name: string; comaxCode: number | null };

export function normalizeSupplierName(input: string | null | undefined): string {
  if (!input) return "";
  let s = String(input).trim().toLowerCase().replace(/\s+/g, " ");
  s = s.replace(/\s*-\s*מלאי\s*$/u, "").replace(/^\s*מלאי\s*-\s*/u, "");
  s = s.replace(/\s*בע(?:["'״׳]|'')?\s*מ\.?\s*$/u, "");
  return s.replace(/\s+/g, " ").trim();
}

export type SupplierIndex = {
  byCode: Map<number, number>;
  byName: Map<string, number>;
  /** null = השם המנורמל שייך ליותר מספק אחד. */
  byNormalized: Map<string, number | null>;
};

export function buildSupplierIndex(suppliers: readonly SupplierRef[]): SupplierIndex {
  const index: SupplierIndex = { byCode: new Map(), byName: new Map(), byNormalized: new Map() };
  for (const s of suppliers) {
    if (s.comaxCode !== null) index.byCode.set(s.comaxCode, s.id);
    index.byName.set(s.name.trim(), s.id);
    const key = normalizeSupplierName(s.name);
    if (!key) continue;
    const existing = index.byNormalized.get(key);
    index.byNormalized.set(key, existing === undefined || existing === s.id ? s.id : null);
  }
  return index;
}

export function linkSupplier(index: SupplierIndex, row: { code: number | null; name: string | null }): number | null {
  if (row.code !== null) {
    const byCode = index.byCode.get(row.code);
    if (byCode !== undefined) return byCode;
  }
  if (!row.name) return null;
  const exact = index.byName.get(row.name.trim());
  if (exact !== undefined) return exact;
  return index.byNormalized.get(normalizeSupplierName(row.name)) ?? null;
}
