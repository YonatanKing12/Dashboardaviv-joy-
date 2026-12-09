/** עזרי תצוגה של מודול השכר. מספרים עוברים תמיד דרך lib/format. */
import { formatNumber, formatShekel } from "@/lib/format";
import type { MetricUnit } from "../domain/payroll";
import type { PeriodStatus } from "../types";

export function formatMetric(value: number | null, unit: MetricUnit): string {
  if (unit === "nis") return formatShekel(value);
  return formatNumber(value, { digits: value !== null && !Number.isInteger(value) ? 1 : 0 });
}

export const STATUS_LABELS: Record<PeriodStatus, string> = {
  draft: "טיוטה",
  active: "פעילה",
  closed: "נסגרה",
};

export const SCOPE_LABELS = { agent: "סוכן", manager: "מנהל" } as const;
