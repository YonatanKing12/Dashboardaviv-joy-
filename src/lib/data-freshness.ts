/**
 * "מעודכן עד": התאריך האחרון שהצינור הלילי הצליח לטעון.
 *
 * ערך זמני. שלב 1 יחליף את גוף הפונקציה בקריאה מ-mart.data_status
 * (last_success_at, ARCHITECTURE סעיף 6.2). עד אז אין נתונים, ולכן מוחזר null
 * ולא תאריך מומצא.
 */
export type DataFreshness = { asOf: Date | null };

export async function getDataFreshness(): Promise<DataFreshness> {
  return { asOf: null };
}
