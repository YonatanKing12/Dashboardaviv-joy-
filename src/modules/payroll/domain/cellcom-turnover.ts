/**
 * מכירות סלקום במחזור לבונוס (כלל 14 ב-domain/payroll.ts).
 *
 * החלטת הבעלים, 9.12.2026: "סוכנים למחזור כללי, מנהלים למחזור ברזלים".
 *   סוכן: סכום מכירות הסלקום הפעילות שלו בחודש התקופה מצורף למדד המחזור (mazor).
 *   מנהל: סכום מכירות הסלקום הפעילות של הסניף שלו מצורף למדד מחזור המכשירים (mazor_brzl).
 *
 * הסכומים מגיעים מה-view app.cellcom_monthly_by_agent, שמסכם במסד רק מכירות
 * פעילות (status = 'active'), שורה לכל חודש, סניף וסוכן. כאן לא נקראות שורות
 * מכירה בודדות ואין חישוב שכר: רק סיכום השורות והצירוף למדד. הקובץ טהור.
 */
import { METRIC, type CellcomAddition, type PayScope } from "./payroll";

/** לאיזה מדד מצורפות מכירות הסלקום, לפי סוג השכר. */
export const CELLCOM_TURNOVER_METRIC: Record<PayScope, string> = {
  agent: METRIC.turnover,
  manager: METRIC.deviceTurnover,
};

/** שורה מ-app.cellcom_monthly_by_agent, של חודש אחד. */
export type CellcomMonthlyRow = { store_id: number; employee_id: number; amount: number | string | null };

export type CellcomTotals = { byEmployee: Map<number, number>; byStore: Map<number, number> };

const round2 = (n: number) => Math.round(n * 100) / 100;

/** סכום מכירות הסלקום של חודש אחד, לכל סוכן (בכל הסניפים שבהם מכר) ולכל סניף (מכל הסוכנים). */
export function cellcomTotals(rows: readonly CellcomMonthlyRow[]): CellcomTotals {
  const byEmployee = new Map<number, number>();
  const byStore = new Map<number, number>();
  for (const row of rows) {
    const amount = row.amount === null ? NaN : Number(row.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    byEmployee.set(row.employee_id, round2((byEmployee.get(row.employee_id) ?? 0) + amount));
    byStore.set(row.store_id, round2((byStore.get(row.store_id) ?? 0) + amount));
  }
  return { byEmployee, byStore };
}

/** הסכום ששייך לעובד אחד: לסוכן המכירות שלו, למנהל המכירות של הסניף שלו. */
export function cellcomAmountFor(
  totals: CellcomTotals,
  payScope: PayScope,
  employeeId: number,
  storeId: number | null,
): number {
  if (payScope === "manager") return storeId === null ? 0 : (totals.byStore.get(storeId) ?? 0);
  return totals.byEmployee.get(employeeId) ?? 0;
}

/**
 * מצרף את מכירות הסלקום למדד המחזור של העובד ומחזיר מדדים חדשים (הקלט לא משתנה).
 * בלי מכירות: המדדים כמו שהם, ואין מה לדווח. מדד שאין לו נתון נשאר בלי נתון, והמכירות
 * מדווחות כ"לא צורפו": סלקום לבדו אינו מחזור, וחוסר בנתון לא הופך בשקט למספר.
 */
export function addCellcomToTurnover(
  payScope: PayScope,
  metrics: Readonly<Record<string, number>>,
  cellcomAmount: number,
): { metrics: Readonly<Record<string, number>>; cellcom: CellcomAddition | null } {
  if (!Number.isFinite(cellcomAmount) || cellcomAmount <= 0) return { metrics, cellcom: null };
  const metricKey = CELLCOM_TURNOVER_METRIC[payScope];
  const amount = round2(cellcomAmount);
  const current = metrics[metricKey];
  if (typeof current !== "number" || !Number.isFinite(current)) {
    return { metrics, cellcom: { metricKey, amount, added: false } };
  }
  return { metrics: { ...metrics, [metricKey]: round2(current + amount) }, cellcom: { metricKey, amount, added: true } };
}
