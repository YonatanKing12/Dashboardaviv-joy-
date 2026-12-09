import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { formatShekel } from "@/lib/format";

/**
 * מספר בתוך משפט: גופן המספרים, וכיוון שמור כדי שהסכום והסימן לא יתהפכו בטקסט
 * מימין לשמאל. הערך מגיע כבר מפורמט (formatNumber, formatPercent...).
 */
export function Num({ children, className }: { children: ReactNode; className?: string }) {
  return <bdi className={cx("num", className)}>{children}</bdi>;
}

/** סכום בשקלים בתוך משפט או שורה. לא נשבר בין הסכום לסימן. */
export function Money({ value, agorot = false, className }: { value: number | null | undefined; agorot?: boolean; className?: string }) {
  return <bdi className={cx("num whitespace-nowrap", className)}>{formatShekel(value, { agorot })}</bdi>;
}
