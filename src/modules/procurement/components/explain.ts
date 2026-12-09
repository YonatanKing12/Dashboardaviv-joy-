/** ניסוח ההסבר הקצר שליד כל שורה. טקסט בלבד, בלי חישוב: המספרים מגיעים מ-domain. */
import { formatNumber } from "@/lib/format";
import type { StuckLine, SuggestionLine } from "../domain/suggestions";
import type { OrderStatus } from "../types";

export function daysText(days: number): string {
  const whole = Math.floor(days);
  if (whole < 1) return "פחות מיום";
  if (whole === 1) return "יום אחד";
  if (whole === 2) return "יומיים";
  return `${formatNumber(whole)} ימים`;
}

/** "נמכרו 12 ב-30 יום. במלאי 3, מספיק ל-7 ימים." */
export function explainSuggestion(line: SuggestionLine): string {
  const sold = line.shortHistory
    ? `פריט חדש: נמכרו ${formatNumber(line.soldInWindow)} ב-${formatNumber(line.daysMeasured)} ימים.`
    : `נמכרו ${formatNumber(line.soldInWindow)} ב-${formatNumber(line.windowDays)} יום.`;
  const onOrder = line.onOrderQty > 0 ? ` ועוד ${formatNumber(line.onOrderQty)} בדרך` : "";
  if (line.stockQty <= 0) {
    const stock = line.stockIsNegative ? "המלאי הרשום שלילי, נחשב כאפס" : "אזל מהמלאי";
    return line.onOrderQty > 0 && line.coverDays !== null
      ? `${sold} ${stock},${onOrder}, מספיק ל${daysTextJoined(line.coverDays)}.`
      : `${sold} ${stock}.`;
  }
  const cover = line.coverDays === null ? "" : `, מספיק ל${daysTextJoined(line.coverDays)}`;
  return `${sold} במלאי ${formatNumber(line.stockQty)}${onOrder}${cover}.`;
}

function daysTextJoined(days: number): string {
  const text = daysText(days);
  return /^\d/.test(text) ? `-${text}` : text;
}

export function explainStuck(line: StuckLine): string {
  if (line.kind === "not_moving") {
    return line.daysSinceLastSale === null ? "אין אף מכירה רשומה" : `לא נמכר כבר ${daysText(line.daysSinceLastSale)}`;
  }
  return line.coverDays === null ? "מלאי גדול מדי" : `מספיק ל${daysTextJoined(line.coverDays)} בקצב הנוכחי`;
}

export const STUCK_LABELS = { not_moving: "לא זז", overstock: "עודף" } as const;

export const STATUS_LABELS: Record<OrderStatus, string> = {
  draft: "טיוטה",
  sent: "נשלחה לספק",
  received: "התקבלה",
  canceled: "בוטלה",
};

export const STATUS_TONES = { draft: "neutral", sent: "warning", received: "positive", canceled: "neutral" } as const;

/** "לפריט אחד" או "ל-5 פריטים", לפתיחת משפט. */
export function forItemsText(count: number): string {
  return count === 1 ? "לפריט אחד" : `ל-${formatNumber(count)} פריטים`;
}

export function itemsText(count: number): string {
  return count === 1 ? "פריט אחד" : `${formatNumber(count)} פריטים`;
}
