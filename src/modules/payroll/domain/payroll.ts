/**
 * חישוב שכר ובונוס: המקום היחיד במערכת (ARCHITECTURE סעיף 7).
 *
 * מסך הבעלים, הקובץ לרואה החשבון, הפורטל של העובד וסגירת התקופה קוראים כולם
 * ל-computePayroll. אין חישוב שכר בשום מקום אחר, ואין כללים או תעריפים בקוד:
 * הכול מגיע כקלט מהמסד. הקובץ טהור: בלי מסד, בלי React, בלי שעון.
 *
 * ── הכללים, ומאיפה כל אחד בא ──────────────────────────────────────────────
 * מקורות: [מנוע] lib/bonus/engine.ts הישן · [שכבה] lib/bonus/payroll.ts הישן ·
 * [פורטל] ה-JavaScript של portal-v2.html הישן · [מיפוי] docs/legacy-mapping/04 ·
 * [כלל N] docs/legacy-mapping/07, טבלת הכללים · [הנחיה] הנחיית הבנייה של המודול.
 * כשהמקורות סותרים, הפורטל גובר ([כלל 52]: "מה שרשום בפורטל זאת האמת").
 *
 *  1. מדרגה: הבונוס הוא הערך של המדרגה הגבוהה ביותר שהסף שלה הושג (ערך ≥ סף).
 *     לא סכום מדרגות. [מנוע, פורטל]. המדרגות ממוינות כאן; המנוע הישן הניח
 *     שהן ממוינות ולא בדק [מיפוי 5].
 *  2. קטגוריית אחוז: הבונוס הוא שיעור המדרגה כפול כל ערך המדד, לא רק החלק שמעל
 *     הסף [מנוע, פורטל]. הסכום מעוגל לשקל שלם [מנוע; הפורטל לא עיגל. הכרעה:
 *     מעגלים, כי הקובץ לרואה החשבון בשקלים שלמים].
 *  3. אילו קטגוריות משולמות: בדיוק אלה שיש להן כלל בתקופה. אין רשימת קטגוריות
 *     בקוד. (בישן היו שלוש רשימות שונות: 10 במנוע, 7 בפורטל, 10 אחרות למנהל.)
 *  4. כללי סוכן: כלל של הסניף (store_id) גובר על הכלל הכללי, קטגוריה-קטגוריה;
 *     קטגוריה שאין לה כלל סניפי יורשת את הכללי [שכבה, פורטל].
 *     כללי מנהל: רק הכללים של הסניף שלו. המדדים של מנהל הם מדדי הסניף.
 *  5. שער רווחיות: כלל עם min_profit_pct > 0 משלם רק אם רווח חלקי מחזור ≥ השער
 *     [מנוע]. בישן השער לא הופעל בפועל על שכר המנהל [שכבה, כלל 53]; כאן הוא
 *     מופעל רק כשהכלל במסד מגדיר אותו, כך ששער 0 משחזר את ההתנהגות ההיא.
 *  6. בסיס סוכן: שעות 100% + שעות 125% × 1.25 + שעות 150% × 1.5, כפול התעריף
 *     השעתי, מעוגל לשקל [מנוע]. התעריף: האישי של העובד אם הוגדר, אחרת של
 *     התקופה [הנחיה: מהמסד, לא מקבוע]. בסיס חודשי קבוע של עובד מחליף את
 *     הבסיס השעתי ואינו תלוי בימים [שכבה, פורטל].
 *     בסיס מנהל: הבסיס הקבוע האישי אם הוגדר, אחרת בסיס המנהלים של התקופה.
 *  7. בונוס ישיר (המדד b_direct) מתווסף כמו שהוא [מנוע, פורטל].
 *  8. תקרה: בסיס + בונוס מיעדים + בונוס ישיר + תוספות ידניות (אוכל, הבראה,
 *     נסיעות, שונות) לא עולים יחד על תקרת סוג השכר של התקופה. בלי תקרה במסד,
 *     אין תקרה [מנוע, פורטל]. התקרה חלה גם על הסכום לתשלום וגם על הצפי, כאן,
 *     ולכן על כל מי שקורא לפונקציה [הנחיה; בישן היא חלה בפורטל ולא בקובץ
 *     לרואה החשבון].
 *     [החלטת הבעלים 9.12.2026: "שום דבר לא עולה על התקרה", ולכן התוספות
 *     הידניות בתוך התקרה. עד אז הן חושבו אחריה.]
 *     קנסות מופחתים אחרי התקרה, כך שקנס תמיד מקטין את הסכום לתשלום:
 *     סך הכול = הנמוך מבין התקרה ו-(בסיס + בונוסים + בונוס ישיר + תוספות),
 *     פחות קנסות. [קנסות אחרי התקרה: הקריאה שלנו להחלטה. לאישור.]
 *  9. הסכום לתשלום מחושב על מה שהושג בפועל. הצפי לסוף החודש מוצג לצידו ואינו
 *     משולם. [הכרעה: המנוע הישן בדק מדרגות מול הצפי בלבד; הפורטל הציג גם
 *     "נצבר" וגם "צפי". בתקופה שהסתיימה השניים זהים. לאישור.]
 * 10. צפי: ערך × ימים בחודש ÷ ימי לוח שעברו [מנוע, פורטל, כלל "צפי לפי ימי
 *     לוח"]. הימים הם של התקופה, לא ימי העבודה האישיים [שכבה]. כשעוד לא עבר
 *     יום, הצפי שווה לערך בפועל [פורטל; המנוע החזיר 0]. בסיס שעתי ובונוס ישיר
 *     מוכפלים באותו יחס [שכבה, פורטל, כלל 54]; בסיס קבוע לא.
 * 11. יחס שכר לרווח: צפי השכר בלי תוספות ובלי קנסות (בסיס + בונוסים + בונוס
 *     ישיר, ולא יותר מהתקרה) חלקי צפי הרווח. [לא השתנה בהחלטת 9.12.2026.] מעל הסף
 *     הצהוב: אזהרה; מעל האדום: התראה; שוויון אינו חריגה [מנוע]. בלי נתון רווח
 *     או בלי ספים בתקופה: אין יחס (לא "תקין").
 * 12. אין גיבוי שקט [הנחיה, מיפוי 4.7]: בלי כללים לעובד, בלי תעריף או בלי בסיס,
 *     התוצאה היא שגיאה מפורשת ולא סכום. מדד שחסר אינו אפס שקט: הרכיב מסומן
 *     "אין נתון" והבונוס שלו 0.
 * 13. מי מנהל ומי סוכן: עובד שתפקידו manager מחושב כמנהל; כל עובד פעיל אחר
 *     (חוץ מבעלים) מחושב כסוכן שעתי [שכבה]. ההחלטה מתקבלת בקורא, לא כאן.
 *
 * 14. מכירות סלקום במחזור לבונוס [החלטת הבעלים 9.12.2026: "סוכנים למחזור
 *     כללי, מנהלים למחזור ברזלים"]: לסוכן, סכום מכירות הסלקום הפעילות שלו בחודש
 *     התקופה מצורף למדד המחזור (mazor). למנהל, סכום מכירות הסלקום הפעילות של
 *     הסניף מצורף למדד מחזור המכשירים (mazor_brzl). הצירוף עצמו נעשה לפני
 *     הקריאה, ב-domain/cellcom-turnover.ts, וכאן הוא מגיע כבר בתוך metrics, עם
 *     input.cellcom שאומר כמה צורף ולאיזה מדד. מדד שאין לו נתון נשאר "אין נתון":
 *     סלקום לבדו אינו מחזור (כלל 12). שער הרווחיות (כלל 5) נבדק מול המחזור בלי
 *     סלקום, כי גם נתון הרווח אינו כולל סלקום. [הקריאה שלנו, לאישור.]
 *     (בישן צורף מ-1/12/2026 במסך השכר בלבד, לא בפורטל; שאלה 5 במיפוי.)
 */

export type PayScope = "agent" | "manager";
export type MetricUnit = "nis" | "units" | "hours" | "days";
export type PayoutKind = "fixed" | "percent";
export type AdjustmentKind = "food" | "recreation" | "travel" | "other" | "fine";

export type Tier = {
  threshold: number;
  /** ₪ בקטגוריית סכום קבוע; שיעור (0.03 = 3%) בקטגוריית אחוז. */
  payout: number;
};

export type BonusRule = {
  payScope: PayScope;
  /** null = כלל כללי לכל הסניפים (סוכנים בלבד). */
  storeId: number | null;
  categoryKey: string;
  label: string;
  metricKey: string;
  unit: MetricUnit;
  payout: PayoutKind;
  /** שער רווחיות. 0 = בלי. */
  minProfitPct: number;
  sortOrder: number;
  tiers: Tier[];
};

export type PeriodTerms = {
  daysInMonth: number;
  /** ימי לוח שעברו בתקופה, לפי הנתונים שהועלו. */
  daysElapsed: number;
  ratioYellow: number | null;
  ratioRed: number | null;
};

export type ScopeRates = {
  hourlyRate: number | null;
  baseAmount: number | null;
  capAmount: number | null;
};

export type Adjustment = {
  kind: AdjustmentKind;
  /** תמיד חיובי. קנס מופחת. */
  amount: number;
  note: string | null;
};

export type PayrollInput = {
  payScope: PayScope;
  storeId: number | null;
  period: PeriodTerms;
  /** שורת התעריפים של סוג השכר הזה בתקופה. null = לא הוגדרה. */
  rates: ScopeRates | null;
  /** כל כללי התקופה. הפונקציה בוחרת את אלה שחלים על העובד. */
  rules: readonly BonusRule[];
  /** מדדי העובד (לסוכן) או מדדי הסניף (למנהל). מפתח שחסר = אין נתון. */
  metrics: Readonly<Record<string, number>>;
  personal: { hourlyRate: number | null; fixedBase: number | null };
  adjustments: readonly Adjustment[];
  /** כלל 14: מכירות הסלקום של העובד (סוכן) או של הסניף (מנהל) בחודש התקופה. בלי שדה = אין. */
  cellcom?: CellcomAddition | null;
};

/** כלל 14: כמה מכירות סלקום יש, לאיזה מדד הן שייכות, והאם צורפו אליו. */
export type CellcomAddition = {
  metricKey: string;
  /** סכום המכירות הפעילות בחודש התקופה, בשקלים. */
  amount: number;
  /** true: הסכום כבר בתוך metrics[metricKey]. false: למדד אין נתון, ולכן לא צורף. */
  added: boolean;
};

export type NextTier = {
  threshold: number;
  /** כמה חסר מהערך בפועל עד הסף. */
  gap: number;
  /** כמה בונוס יתווסף אם מגיעים בדיוק לסף. */
  extraBonus: number;
  /** קצב יומי נדרש בימים שנשארו. null כשלא נשארו ימים. */
  perDayNeeded: number | null;
  /** האם הצפי לסוף החודש כבר מגיע לסף הזה. */
  onTrack: boolean;
};

export type BonusComponent = {
  categoryKey: string;
  label: string;
  metricKey: string;
  unit: MetricUnit;
  payout: PayoutKind;
  /** הערך בפועל. null = אין נתון למדד הזה. */
  value: number | null;
  forecastValue: number | null;
  tiers: Tier[];
  /** המדרגה שהושגה בפועל. */
  reached: Tier | null;
  /** הבונוס על מה שהושג בפועל, בשקלים שלמים. */
  amount: number;
  /** הבונוס אם הקצב נשמר עד סוף החודש. */
  forecastAmount: number;
  /** השער לא הושג, ולכן הבונוס 0 גם אם המדרגה הושגה. */
  blockedByGate: boolean;
  next: NextTier | null;
  /** משפט אחד בעברית שמסביר איך יצא הסכום. */
  explain: string;
};

export type BaseBreakdown = {
  kind: "hourly" | "fixed";
  amount: number;
  forecast: number;
  hourlyRate: number | null;
  hours: { h100: number; h125: number; h150: number } | null;
  explain: string;
};

export type ProfitRatio = { ratio: number; level: "ok" | "warn" | "alert" };

export type PayrollBreakdown = {
  ok: true;
  payScope: PayScope;
  base: BaseBreakdown;
  components: BonusComponent[];
  /** סך הבונוס מיעדים (בפועל). */
  bonusTotal: number;
  directBonus: number;
  /** בסיס + בונוס מיעדים + בונוס ישיר, לפני תוספות ולפני תקרה. */
  subtotal: number;
  cap: {
    amount: number | null;
    /** הסכום שנבדק מול התקרה (checked) גבוה ממנה. */
    applied: boolean;
    /** כמה ירד בגלל התקרה: checked פחות התקרה. 0 כשהתקרה לא חלה. */
    reducedBy: number;
    /**
     * הסכום שנבדק מול התקרה: subtotal ועוד התוספות הידניות (בלי קנסות).
     * חסר בתוצאה שהוקפאה לפני 9.12.2026: שם התקרה נבדקה מול subtotal לבדו,
     * והתוספות חושבו אחריה.
     */
    checked?: number;
  };
  additions: number;
  fines: number;
  adjustments: Adjustment[];
  /** הסכום לתשלום: subtotal ועוד תוספות, לא יותר מהתקרה, ואז פחות קנסות. */
  total: number;
  forecast: {
    base: number;
    bonusTotal: number;
    directBonus: number;
    capApplied: boolean;
    /** צפי לסוף החודש: עם התוספות שכבר נרשמו, לא יותר מהתקרה, ואז פחות הקנסות שכבר נרשמו. */
    total: number;
  };
  profitRatio: ProfitRatio | null;
  /** כלל 14: מכירות הסלקום שנכנסו לחישוב. חסר או null: לא היו (או תוצאה שהוקפאה לפני 9.12.2026). */
  cellcom?: CellcomAddition | null;
  /** נתונים חסרים שהמשתמש צריך לדעת עליהם. */
  warnings: string[];
};

export type PayrollErrorReason = "no_rules" | "no_rate" | "no_base" | "no_store" | "bad_period";

export type PayrollError = { ok: false; reason: PayrollErrorReason; message: string };

export type PayrollOutcome = PayrollBreakdown | PayrollError;

export const ADJUSTMENT_LABELS: Record<AdjustmentKind, string> = {
  food: "אוכל",
  recreation: "הבראה",
  travel: "נסיעות",
  other: "שונות",
  fine: "קנס",
};

/** מפתחות המדדים שהחישוב עצמו מכיר (מרשם המדדים במסד). כל השאר מגיע מהכללים. */
export const METRIC = {
  h100: "h100",
  h125: "h125",
  h150: "h150",
  directBonus: "b_direct",
  profit: "profit",
  turnover: "mazor",
  deviceTurnover: "mazor_brzl",
} as const;

const round0 = (n: number) => Math.round(n);
const round2 = (n: number) => Math.round(n * 100) / 100;

function num(n: number): string {
  return new Intl.NumberFormat("he-IL", { maximumFractionDigits: 2 }).format(n);
}
function qty(n: number, unit: MetricUnit): string {
  return unit === "nis" ? `${num(round0(n))} ₪` : num(n);
}
function pct(rate: number): string {
  return `${num(round2(rate * 100))}%`;
}

/** מדרגות תקינות בלבד, בסדר עולה. */
export function sortTiers(tiers: readonly Tier[]): Tier[] {
  return tiers
    .filter((t) => Number.isFinite(t.threshold) && Number.isFinite(t.payout) && t.threshold > 0)
    .slice()
    .sort((a, b) => a.threshold - b.threshold);
}

/** כלל 1: המדרגה הגבוהה ביותר שהסף שלה הושג. */
export function reachedTier(value: number, tiers: readonly Tier[]): Tier | null {
  let found: Tier | null = null;
  for (const tier of sortTiers(tiers)) {
    if (value >= tier.threshold) found = tier;
  }
  return found;
}

/** כללים 1 ו-2: הבונוס של קטגוריה אחת עבור ערך נתון, בשקלים שלמים. */
export function tierBonus(value: number, tiers: readonly Tier[], payout: PayoutKind): number {
  const tier = reachedTier(value, tiers);
  if (!tier) return 0;
  return payout === "percent" ? round0(value * tier.payout) : round0(tier.payout);
}

/** כלל 10: היחס שבו מכפילים ערך בפועל כדי לקבל צפי לסוף החודש. */
export function forecastFactor(period: Pick<PeriodTerms, "daysInMonth" | "daysElapsed">): number {
  const { daysInMonth, daysElapsed } = period;
  if (!(daysElapsed > 0) || !(daysInMonth > 0) || daysElapsed >= daysInMonth) return 1;
  return daysInMonth / daysElapsed;
}

/** מספר הימים בחודש, מהלוח. `month` בצורת YYYY-MM או YYYY-MM-DD. */
export function daysInMonthOf(month: string): number {
  const match = /^(\d{4})-(\d{2})/.exec(month);
  if (!match) throw new Error(`חודש לא תקין: ${month}`);
  const year = Number(match[1]);
  const monthIndex = Number(match[2]);
  if (monthIndex < 1 || monthIndex > 12) throw new Error(`חודש לא תקין: ${month}`);
  return new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
}

/**
 * ימי הלוח שעברו בתקופה, לפי התאריך האחרון שיש לו נתונים.
 * לפני תחילת החודש: 0. אחרי סופו: כל החודש.
 */
export function daysElapsedFor(month: string, dataTo: string | null): number {
  if (!dataTo) return 0;
  const monthKey = month.slice(0, 7);
  const dataKey = dataTo.slice(0, 7);
  if (dataKey < monthKey) return 0;
  const total = daysInMonthOf(month);
  if (dataKey > monthKey) return total;
  const day = Number(dataTo.slice(8, 10));
  return Number.isFinite(day) ? Math.min(Math.max(day, 0), total) : 0;
}

/** כלל 4: הכללים שחלים על עובד אחד, לפי סדר התצוגה. */
export function rulesFor(rules: readonly BonusRule[], payScope: PayScope, storeId: number | null): BonusRule[] {
  const scoped = rules.filter((r) => r.payScope === payScope);
  const chosen = new Map<string, BonusRule>();
  if (payScope === "agent") {
    for (const rule of scoped) if (rule.storeId === null) chosen.set(rule.categoryKey, rule);
  }
  if (storeId !== null) {
    for (const rule of scoped) if (rule.storeId === storeId) chosen.set(rule.categoryKey, rule);
  }
  return [...chosen.values()].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.categoryKey.localeCompare(b.categoryKey),
  );
}

function metricOf(metrics: Readonly<Record<string, number>>, key: string): number | null {
  const value = metrics[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function bonusForUnit(tier: Tier | null, value: number, payout: PayoutKind): number {
  if (!tier) return 0;
  return payout === "percent" ? round0(value * tier.payout) : round0(tier.payout);
}

function buildComponent(
  rule: BonusRule,
  metrics: Readonly<Record<string, number>>,
  period: PeriodTerms,
  cellcom: CellcomAddition | null = null,
): BonusComponent {
  // כלל 14: כמה מכירות סלקום כבר בתוך המדד הזה, ובתוך המחזור הכללי.
  const cellcomIn = (key: string) => (cellcom && cellcom.added && cellcom.metricKey === key ? cellcom.amount : 0);
  const tiers = sortTiers(rule.tiers);
  const value = metricOf(metrics, rule.metricKey);
  const factor = forecastFactor(period);
  const base = {
    categoryKey: rule.categoryKey,
    label: rule.label,
    metricKey: rule.metricKey,
    unit: rule.unit,
    payout: rule.payout,
    tiers,
  };

  if (value === null) {
    return {
      ...base,
      value: null,
      forecastValue: null,
      reached: null,
      amount: 0,
      forecastAmount: 0,
      blockedByGate: false,
      next: null,
      explain: "אין נתון למדד הזה בתקופה, ולכן אין בונוס.",
    };
  }

  // כלל 5: שער רווחיות.
  let gateOpen = true;
  let gateNote = "";
  if (rule.minProfitPct > 0) {
    const profit = metricOf(metrics, METRIC.profit);
    const turnoverWithCellcom = metricOf(metrics, METRIC.turnover);
    // הרווח אינו כולל סלקום, ולכן גם המחזור שמולו הוא נבדק.
    const turnover = turnoverWithCellcom === null ? null : turnoverWithCellcom - cellcomIn(METRIC.turnover);
    if (profit === null || turnover === null) {
      gateOpen = false;
      gateNote = `הבונוס מותנה ברווחיות של ${pct(rule.minProfitPct)} לפחות, ואין נתון רווח או מחזור לבדוק מולו.`;
    } else {
      const margin = turnover > 0 ? profit / turnover : 0;
      gateOpen = margin >= rule.minProfitPct;
      if (!gateOpen) {
        gateNote = `הבונוס מותנה ברווחיות של ${pct(rule.minProfitPct)} לפחות; הרווחיות בפועל ${pct(margin)}.`;
      }
    }
  }

  const forecastValue = value * factor;
  const reached = reachedTier(value, tiers);
  const forecastReached = reachedTier(forecastValue, tiers);
  const earned = bonusForUnit(reached, value, rule.payout);
  const amount = gateOpen ? earned : 0;
  const forecastAmount = gateOpen ? bonusForUnit(forecastReached, forecastValue, rule.payout) : 0;

  const nextTier = tiers.find((t) => t.threshold > value) ?? null;
  let next: NextTier | null = null;
  if (nextTier) {
    const daysLeft = Math.max(0, period.daysInMonth - period.daysElapsed);
    const gap = nextTier.threshold - value;
    next = {
      threshold: nextTier.threshold,
      gap,
      extraBonus: Math.max(0, bonusForUnit(nextTier, nextTier.threshold, rule.payout) - earned),
      perDayNeeded: daysLeft > 0 ? gap / daysLeft : null,
      onTrack: forecastValue >= nextTier.threshold,
    };
  }

  let explain: string;
  if (!reached) {
    const first = tiers[0];
    explain = first
      ? `${qty(value, rule.unit)} עד עכשיו. המדרגה הראשונה מתחילה ב-${qty(first.threshold, rule.unit)}.`
      : "לכלל הזה אין מדרגות.";
  } else if (rule.payout === "percent") {
    explain = `${qty(value, rule.unit)} עברו את המדרגה של ${qty(reached.threshold, rule.unit)}: ${pct(reached.payout)} מכל הסכום.`;
  } else {
    explain = `${qty(value, rule.unit)} עברו את המדרגה של ${qty(reached.threshold, rule.unit)}, ששווה ${num(round0(reached.payout))} ₪.`;
  }
  const cellcomHere = cellcomIn(rule.metricKey);
  if (cellcomHere > 0) explain = `${explain} כולל ${qty(cellcomHere, "nis")} ממכירות סלקום.`;
  if (gateNote) explain = `${explain} ${gateNote}`;

  return {
    ...base,
    value,
    forecastValue,
    reached,
    amount,
    forecastAmount,
    blockedByGate: !gateOpen,
    next,
    explain,
  };
}

function fail(reason: PayrollErrorReason, message: string): PayrollError {
  return { ok: false, reason, message };
}

/**
 * השכר של עובד אחד בתקופה אחת, עם פירוט מלא.
 * מחזיר שגיאה מפורשת כשחסר מה שאי אפשר לחשב בלעדיו (כלל 12).
 */
export function computePayroll(input: PayrollInput): PayrollOutcome {
  const { period, payScope, metrics } = input;

  if (!(period.daysInMonth >= 28 && period.daysInMonth <= 31) || period.daysElapsed < 0) {
    return fail("bad_period", "מספר הימים של התקופה לא תקין.");
  }
  if (payScope === "manager" && input.storeId === null) {
    return fail("no_store", "המנהל לא משויך לסניף, ולכן אין לפי מה לחשב את הבונוס שלו.");
  }

  const rules = rulesFor(input.rules, payScope, input.storeId);
  if (rules.length === 0) {
    return fail(
      "no_rules",
      payScope === "manager"
        ? "לא הוגדרו כללי בונוס למנהל של הסניף הזה בתקופה."
        : "לא הוגדרו כללי בונוס לסוכנים בתקופה.",
    );
  }

  const factor = forecastFactor(period);
  const warnings: string[] = [];

  // כלל 6: בסיס.
  let base: BaseBreakdown;
  const fixedBase = input.personal.fixedBase;
  if (payScope === "manager") {
    const amount = fixedBase !== null && fixedBase > 0 ? fixedBase : (input.rates?.baseAmount ?? null);
    if (amount === null) {
      return fail("no_base", "לא הוגדר בסיס חודשי למנהלים בתקופה.");
    }
    base = {
      kind: "fixed",
      amount: round0(amount),
      forecast: round0(amount),
      hourlyRate: null,
      hours: null,
      explain: fixedBase !== null && fixedBase > 0 ? "בסיס חודשי קבוע, אישי." : "בסיס חודשי קבוע של מנהלים בתקופה.",
    };
  } else if (fixedBase !== null && fixedBase > 0) {
    base = {
      kind: "fixed",
      amount: round0(fixedBase),
      forecast: round0(fixedBase),
      hourlyRate: null,
      hours: null,
      explain: "בסיס חודשי קבוע, במקום שכר לפי שעות.",
    };
  } else {
    const rate = input.personal.hourlyRate ?? input.rates?.hourlyRate ?? null;
    if (rate === null) {
      return fail("no_rate", "לא הוגדר תעריף שעתי לסוכנים בתקופה, וגם לא תעריף אישי.");
    }
    const h100 = metricOf(metrics, METRIC.h100);
    const h125 = metricOf(metrics, METRIC.h125);
    const h150 = metricOf(metrics, METRIC.h150);
    if (h100 === null && h125 === null && h150 === null) {
      warnings.push("אין נתוני שעות בתקופה, ולכן הבסיס 0.");
    }
    const hours = { h100: h100 ?? 0, h125: h125 ?? 0, h150: h150 ?? 0 };
    const amount = round0(hours.h100 * rate + hours.h125 * rate * 1.25 + hours.h150 * rate * 1.5);
    const parts = [
      `${num(hours.h100)} שעות רגילות`,
      hours.h125 > 0 ? `${num(hours.h125)} שעות ב-125%` : null,
      hours.h150 > 0 ? `${num(hours.h150)} שעות ב-150%` : null,
    ].filter(Boolean);
    base = {
      kind: "hourly",
      amount,
      forecast: round0(amount * factor),
      hourlyRate: rate,
      hours,
      explain: `${parts.join(", ")}, לפי ${num(rate)} ₪ לשעה${input.personal.hourlyRate !== null ? " (תעריף אישי)" : ""}.`,
    };
  }

  // כלל 14.
  const cellcom = input.cellcom && input.cellcom.amount > 0 ? input.cellcom : null;
  if (cellcom && !cellcom.added && rules.some((r) => r.metricKey === cellcom.metricKey)) {
    warnings.push(`מכירות סלקום בסך ${qty(cellcom.amount, "nis")} לא צורפו למחזור, כי עוד אין נתון מחזור בתקופה.`);
  }

  const components = rules.map((rule) => buildComponent(rule, metrics, period, cellcom));
  const missing = components.filter((c) => c.value === null).map((c) => c.label);
  if (missing.length > 0) warnings.push(`אין נתון עבור: ${missing.join(", ")}.`);

  const bonusTotal = components.reduce((sum, c) => sum + c.amount, 0);
  const forecastBonusTotal = components.reduce((sum, c) => sum + c.forecastAmount, 0);

  // כלל 7.
  const directBonus = round0(Math.max(0, metricOf(metrics, METRIC.directBonus) ?? 0));
  const forecastDirect = round0(directBonus * factor);

  const adjustments = input.adjustments.filter((a) => Number.isFinite(a.amount) && a.amount > 0);
  const additions = round2(adjustments.filter((a) => a.kind !== "fine").reduce((s, a) => s + a.amount, 0));
  const fines = round2(adjustments.filter((a) => a.kind === "fine").reduce((s, a) => s + a.amount, 0));

  // כלל 8: תקרה. התוספות הידניות בתוך התקרה; הקנסות מופחתים אחריה.
  const capAmount = input.rates?.capAmount ?? null;
  const hasCap = capAmount !== null && capAmount > 0;
  const subtotal = base.amount + bonusTotal + directBonus;
  const checked = round2(subtotal + additions);
  const capApplied = hasCap && checked > capAmount;
  const afterCap = capApplied ? capAmount : checked;

  const forecastSubtotal = base.forecast + forecastBonusTotal + forecastDirect;
  const forecastChecked = round2(forecastSubtotal + additions);
  const forecastCapApplied = hasCap && forecastChecked > capAmount;
  const forecastAfterCap = forecastCapApplied ? capAmount : forecastChecked;

  // כלל 11.
  let profitRatio: ProfitRatio | null = null;
  const profit = metricOf(metrics, METRIC.profit);
  if (profit !== null && profit > 0 && period.ratioYellow !== null && period.ratioRed !== null) {
    // צפי השכר בלי תוספות ובלי קנסות, ולא יותר מהתקרה.
    const forecastPay = hasCap && forecastSubtotal > capAmount ? capAmount : forecastSubtotal;
    const ratio = forecastPay / (profit * factor);
    profitRatio = {
      ratio,
      level: ratio > period.ratioRed ? "alert" : ratio > period.ratioYellow ? "warn" : "ok",
    };
  }

  return {
    ok: true,
    payScope,
    base,
    components,
    bonusTotal,
    directBonus,
    subtotal,
    cap: {
      amount: hasCap ? capAmount : null,
      applied: capApplied,
      reducedBy: capApplied ? round2(checked - capAmount) : 0,
      checked,
    },
    additions,
    fines,
    adjustments: [...adjustments],
    total: round2(afterCap - fines),
    forecast: {
      base: base.forecast,
      bonusTotal: forecastBonusTotal,
      directBonus: forecastDirect,
      capApplied: forecastCapApplied,
      total: round2(forecastAfterCap - fines),
    },
    profitRatio,
    cellcom,
    warnings,
  };
}

/** סיכום תקופה מתוך תוצאות העובדים. שורה שלא חושבה אינה נספרת בסכום, והיא נספרת בנפרד. */
export function summarize(outcomes: readonly PayrollOutcome[]): {
  total: number;
  forecastTotal: number;
  bonusTotal: number;
  computed: number;
  failed: number;
  capped: number;
} {
  let total = 0;
  let forecastTotal = 0;
  let bonusTotal = 0;
  let computed = 0;
  let failed = 0;
  let capped = 0;
  for (const outcome of outcomes) {
    if (!outcome.ok) {
      failed += 1;
      continue;
    }
    computed += 1;
    total += outcome.total;
    forecastTotal += outcome.forecast.total;
    bonusTotal += outcome.bonusTotal + outcome.directBonus;
    if (outcome.cap.applied) capped += 1;
  }
  return { total: round2(total), forecastTotal: round2(forecastTotal), bonusTotal, computed, failed, capped };
}
