import type { MonthKey } from "../domain/dates";

/**
 * איך בונים קישור בתוך המצפן. העמוד האמיתי יושב ב-"/"; התצוגה המקדימה יושבת
 * בנתיב אחר ושומרת עוד פרמטרים (תפקיד, מקרה). הרכיבים לא יודעים איפה הם.
 */
export type CompassLinks = {
  base: string;
  /** פרמטרים שנשמרים בכל קישור. */
  keep?: Record<string, string>;
  /** החודש שמוצג בלי פרמטר; קישור אליו לא נושא month. */
  latestMonth: MonthKey;
};

export function compassHref(links: CompassLinks, target: { month: MonthKey; branch?: number | null }): string {
  const params = new URLSearchParams(links.keep);
  if (target.month !== links.latestMonth) params.set("month", target.month);
  if (target.branch != null) params.set("branch", String(target.branch));
  const query = params.toString();
  return query ? `${links.base}?${query}` : links.base;
}
