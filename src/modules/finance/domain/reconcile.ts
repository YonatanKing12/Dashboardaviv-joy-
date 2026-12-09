/**
 * התאמת כרטסת: התנועות שלנו מול הכרטסת שהספק שלח.
 *
 * כללים (מיפוי 02 סעיף 3.3, lib/reconcile/match-rows.ts בקוד הישן):
 *   · קודם לפי מספר המסמך: אחרי הסרת כל מה שאינו אות או ספרה, והסרת אפסים מובילים.
 *   · אחר כך לפי חודש וסכום: אותו חודש, אותו כיוון, והפרש של עד שקל אחד.
 *   · הפרש של עד שקל = תואם. אותו מספר מסמך עם סכום אחר = "סכום שונה".
 *   · כל שורה משתתפת בהתאמה אחת בלבד, בשני הצדדים. במערכת הישנה שתי שורות עם אותו חודש
 *     וסכום נדרסו לאחת, ושורה שלנו יכלה להתאים לכמה שורות של הספק (מיפוי 02, בעיה 11).
 *   · כיוון: סכום חיובי מגדיל את החוב לספק, שלילי מקטין. חשבונית של 500 ₪ לא מתאימה
 *     לתשלום של 500 ₪. (במערכת הישנה ההשוואה הייתה בערך מוחלט; כאן הוחמר.)
 *   · התאמה לפי חודש וסכום חלה על כל שורה שלא הותאמה לפי מספר, גם אם יש לה מספר:
 *     הספק והמערכת שלנו רושמים לעיתים מספר אחר לאותה תנועה (מספר שיק מול מספר קבלה).
 */
import { monthKey, daysBetween, type IsoDate } from "./dates";
import { sumAmounts } from "./money";

export const AMOUNT_TOLERANCE = 1;

export type ReconRow = {
  id: string;
  date: IsoDate;
  ref: string | null;
  /** עם סימן. חיובי = מגדיל את החוב לספק. */
  amount: number;
  description: string | null;
};

export type ReconPair = { ours: ReconRow; theirs: ReconRow; by: "ref" | "month_amount"; diff: number };

export type ReconResult = {
  matched: ReconPair[];
  /** אותו מספר מסמך, סכום אחר. diff = הסכום אצל הספק פחות הסכום אצלנו. */
  amountDiff: ReconPair[];
  /** מופיע אצל הספק ולא אצלנו. */
  missingOurs: ReconRow[];
  /** מופיע אצלנו ולא אצל הספק. */
  missingTheirs: ReconRow[];
  totals: { missingOurs: number; missingTheirs: number; amountDiff: number };
};

export function normalizeRef(ref: string | null | undefined): string {
  if (!ref) return "";
  return ref.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/^0+/, "");
}

const sameSide = (a: number, b: number) => a > 0 === b > 0;
const withinTolerance = (a: number, b: number) => Math.abs(a - b) <= AMOUNT_TOLERANCE + 1e-9;
const byDate = (a: ReconRow, b: ReconRow) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

export function reconcile(ours: readonly ReconRow[], theirs: readonly ReconRow[]): ReconResult {
  const usedOurs = new Set<string>();
  const usedTheirs = new Set<string>();
  const matched: ReconPair[] = [];
  const amountDiff: ReconPair[] = [];
  const theirsSorted = [...theirs].sort(byDate);

  const oursByRef = new Map<string, ReconRow[]>();
  for (const row of [...ours].sort(byDate)) {
    const key = normalizeRef(row.ref);
    if (!key) continue;
    const list = oursByRef.get(key) ?? [];
    list.push(row);
    oursByRef.set(key, list);
  }

  const pair = (o: ReconRow, t: ReconRow, by: ReconPair["by"], into: ReconPair[]) => {
    usedOurs.add(o.id);
    usedTheirs.add(t.id);
    into.push({ ours: o, theirs: t, by, diff: sumAmounts([t.amount, -o.amount]) });
  };

  // 1א. אותו מספר ואותו סכום.
  for (const t of theirsSorted) {
    const candidates = oursByRef.get(normalizeRef(t.ref));
    const hit = candidates?.find((o) => !usedOurs.has(o.id) && sameSide(o.amount, t.amount) && withinTolerance(o.amount, t.amount));
    if (hit) pair(hit, t, "ref", matched);
  }

  // 2. אותו חודש, אותו כיוון, סכום בהפרש של עד שקל. הקרוב ביותר בסכום, ואז בתאריך.
  const oursByMonth = new Map<string, ReconRow[]>();
  for (const row of ours) {
    const list = oursByMonth.get(monthKey(row.date)) ?? [];
    list.push(row);
    oursByMonth.set(monthKey(row.date), list);
  }
  for (const t of theirsSorted) {
    if (usedTheirs.has(t.id)) continue;
    let best: ReconRow | null = null;
    let bestScore: [number, number] = [Infinity, Infinity];
    for (const o of oursByMonth.get(monthKey(t.date)) ?? []) {
      if (usedOurs.has(o.id) || !sameSide(o.amount, t.amount) || !withinTolerance(o.amount, t.amount)) continue;
      const score: [number, number] = [Math.abs(o.amount - t.amount), Math.abs(daysBetween(o.date, t.date))];
      if (score[0] < bestScore[0] || (score[0] === bestScore[0] && score[1] < bestScore[1])) {
        best = o;
        bestScore = score;
      }
    }
    if (best) pair(best, t, "month_amount", matched);
  }

  // 1ב. מה שנשאר עם אותו מספר ואותו כיוון: אותו מסמך, סכום שונה.
  for (const t of theirsSorted) {
    if (usedTheirs.has(t.id)) continue;
    const candidates = (oursByRef.get(normalizeRef(t.ref)) ?? []).filter((o) => !usedOurs.has(o.id) && sameSide(o.amount, t.amount));
    const hit = candidates.sort((a, b) => Math.abs(a.amount - t.amount) - Math.abs(b.amount - t.amount))[0];
    if (hit) pair(hit, t, "ref", amountDiff);
  }

  const missingOurs = theirsSorted.filter((t) => !usedTheirs.has(t.id));
  const missingTheirs = [...ours].sort(byDate).filter((o) => !usedOurs.has(o.id));
  return {
    matched,
    amountDiff,
    missingOurs,
    missingTheirs,
    totals: {
      missingOurs: sumAmounts(missingOurs.map((r) => r.amount)),
      missingTheirs: sumAmounts(missingTheirs.map((r) => r.amount)),
      amountDiff: sumAmounts(amountDiff.map((p) => p.diff)),
    },
  };
}
