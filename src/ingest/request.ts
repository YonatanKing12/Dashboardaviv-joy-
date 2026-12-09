/**
 * פענוח הפרמטרים של ‎/api/cron/ingest. טהור, כדי שייבדק בלי Next.
 *
 *   בלי פרמטרים        ריצה רגילה: היום, הימים האחרונים, וכל מה שעוד לא נאסף.
 *   ?date=YYYY-MM-DD   השלמה של יום אחד.
 *   ?from=..&to=..     השלמה של טווח (עד MAX_RANGE_DAYS ימים בקריאה).
 */
import { daysBetween, isIsoDate } from "./dates";
import type { RunTrigger } from "./db/port";
import type { DateRange } from "./plan";

export const MAX_RANGE_DAYS = 45;
const EARLIEST = "2015-01-01"; // כמו האילוץ על התאריכים ב-core

export type IngestRequest =
  | { ok: true; trigger: RunTrigger; range: DateRange | undefined }
  | { ok: false; message: string };

export function parseIngestRequest(params: URLSearchParams, today: string): IngestRequest {
  const date = params.get("date");
  const from = params.get("from");
  const to = params.get("to");

  if (date === null && from === null && to === null) return { ok: true, trigger: "cron", range: undefined };
  if (date !== null && (from !== null || to !== null)) {
    return { ok: false, message: "שולחים date או from ו-to, לא את שניהם" };
  }

  const range = date !== null ? { from: date, to: date } : { from: from ?? "", to: to ?? "" };
  if (!isIsoDate(range.from) || !isIsoDate(range.to)) {
    return { ok: false, message: "תאריך חייב להיות בצורה YYYY-MM-DD, ובטווח צריך גם from וגם to" };
  }
  if (range.from > range.to) return { ok: false, message: "from מאוחר מ-to" };
  if (range.to > today) return { ok: false, message: "אי אפשר לבקש תאריך עתידי" };
  if (range.from < EARLIEST) return { ok: false, message: `אין נתונים לפני ${EARLIEST}` };
  if (daysBetween(range.from, range.to) + 1 > MAX_RANGE_DAYS) {
    return { ok: false, message: `טווח של עד ${MAX_RANGE_DAYS} ימים בקריאה אחת` };
  }
  return { ok: true, trigger: "backfill", range };
}
