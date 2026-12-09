import { formatNumber } from "@/lib/format";

/** כמות: שלמה בלי נקודה, לא שלמה עם ספרה אחת. */
export function formatQty(value: number): string {
  return formatNumber(value, { digits: Number.isInteger(value) ? 0 : 1 });
}
