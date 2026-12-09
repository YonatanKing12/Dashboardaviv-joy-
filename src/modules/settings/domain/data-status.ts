/**
 * מצב הנתונים: מתי רץ הצינור הלילי, האם הצליח, ועד איזה יום הנתונים מגיעים.
 *
 * הכללים העסקיים, ומאיפה הם באים:
 * 1. משימה אחת בלילה מושכת את קובצי קומקס. אם שלב נכשל, הריצה מסומנת כנכשלת והמסכים
 *    מציגים "הנתונים מעודכנים עד" עם התאריך האחרון שהצליח (ARCHITECTURE 6.2).
 * 2. מקור אחד: השורה היחידה ב-mart.data_status (DATA_MODEL 2.3). העמוד הישן "בריאות
 *    נתונים" ספר שורות בעשרות טבלאות והציג מידע שסתר את התצורה; כאן אין ספירה כזאת.
 * 3. "מעודכן עד" הוא היום האחרון שיש לו מכירות (sales_through), ולא השעה שבה הצינור רץ:
 *    ריצה שהצליחה הלילה מביאה את הנתונים של אתמול.
 * 4. נתון חסר מוצג כחסר, לא כאפס ולא כתאריך מומצא.
 * 5. 14 הריצות האחרונות מגיעות מ-mart.ingest_runs_recent (הגירה 0021). לבעל העסק מוצג
 *    מתי, האם הצליחה וכמה שורות נכנסו; שלב הכישלון והודעת השגיאה הגולמית מאחורי "פרטים".
 *
 * ניחושים של המודול, לאישור בעל המערכת:
 * - פיגור של יותר מיומיים בין היום ליום המכירות האחרון מוצג כאזהרה. יום אחד הוא המצב הרגיל.
 * - צינור שלא רץ יותר מ-36 שעות מוצג כאזהרה גם אם הריצה האחרונה הצליחה.
 */
export type DataStatusInput = {
  last_run_at: string | null;
  last_run_status: string | null;
  last_success_at: string | null;
  sales_through: string | null;
  agent_sales_through: string | null;
  stock_through: string | null;
  receipts_through: string | null;
  unclassified_stores: number;
};

export type StatusTone = "positive" | "warning" | "danger" | "neutral";

export type DataStatusSummary = {
  tone: StatusTone;
  /** התשובה האחת בראש המסך. */
  headline: string;
  /** מה זה אומר ומה עושים. */
  detail: string;
  /** היום האחרון שיש לו מכירות, או null כשאין נתונים. */
  dataThrough: string | null;
  /** כמה ימים עברו מאז היום הזה. null כשאין נתונים. */
  lagDays: number | null;
  runLabel: string;
};

export const MAX_NORMAL_LAG_DAYS = 2;
export const MAX_HOURS_BETWEEN_RUNS = 36;

const RUN_LABELS: Record<string, string> = {
  success: "הצליחה",
  partial: "הצליחה חלקית",
  failed: "נכשלה",
  running: "רצה עכשיו",
};

export function runStatusLabel(status: string | null): string {
  if (status === null) return "עוד לא רצה";
  return RUN_LABELS[status] ?? "מצב לא ידוע";
}

/** התאריך בישראל ברגע נתון, בצורת YYYY-MM-DD. */
export function israelDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(now);
}

/** מספר הימים בין שני תאריכים בצורת YYYY-MM-DD. שלילי אם השני מוקדם יותר. */
export function daysBetween(fromDay: string, toDay: string): number {
  const from = Date.parse(`${fromDay.slice(0, 10)}T00:00:00Z`);
  const to = Date.parse(`${toDay.slice(0, 10)}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

function lagText(days: number): string {
  if (days <= 0) return "הנתונים כוללים את היום.";
  if (days === 1) return "הנתונים מגיעים עד אתמול, כרגיל.";
  return `הנתונים בפיגור של ${days} ימים.`;
}

export function summarizeDataStatus(status: DataStatusInput | null, now: Date): DataStatusSummary {
  if (!status || status.last_run_at === null) {
    return {
      tone: "neutral",
      headline: "הצינור הלילי עוד לא רץ",
      detail: "עוד לא נטענו נתונים מקומקס. המסכים יתמלאו אחרי הריצה הראשונה.",
      dataThrough: status?.sales_through ?? null,
      lagDays: null,
      runLabel: runStatusLabel(null),
    };
  }

  const dataThrough = status.sales_through;
  const lagDays = dataThrough ? Math.max(0, daysBetween(dataThrough, israelDate(now))) : null;
  const runLabel = runStatusLabel(status.last_run_status);
  const base = { dataThrough, lagDays, runLabel };

  if (status.last_run_status === "failed") {
    return {
      ...base,
      tone: "danger",
      headline: "הריצה האחרונה נכשלה",
      detail: dataThrough
        ? "המסכים ממשיכים להציג את הנתונים האחרונים שנטענו בהצלחה. צריך לבדוק למה הריצה נכשלה."
        : "עדיין אין נתונים במערכת. צריך לבדוק למה הריצה נכשלה.",
    };
  }
  if (status.last_run_status === "partial") {
    return {
      ...base,
      tone: "warning",
      headline: "הריצה האחרונה הצליחה רק בחלקה",
      detail: "חלק מהקבצים לא נטענו. בדוק למטה איזה סוג נתונים נשאר מאחור.",
    };
  }
  if (status.last_run_status === "running") {
    return { ...base, tone: "neutral", headline: "הצינור רץ עכשיו", detail: "הנתונים יתעדכנו כשהריצה תסתיים." };
  }
  if (status.last_run_status !== "success") {
    return {
      ...base,
      tone: "warning",
      headline: "מצב הריצה האחרונה לא ידוע",
      detail: "המערכת קיבלה מצב שהיא לא מכירה. כדאי לבדוק עם מי שמתחזק אותה.",
    };
  }

  const hoursSinceRun = (now.getTime() - Date.parse(status.last_run_at)) / 3_600_000;
  if (hoursSinceRun > MAX_HOURS_BETWEEN_RUNS) {
    return {
      ...base,
      tone: "warning",
      headline: "הצינור לא רץ בלילה האחרון",
      detail: "הריצה האחרונה הצליחה, אבל מאז לא הייתה ריצה נוספת. הנתונים לא מתעדכנים.",
    };
  }
  if (lagDays === null) {
    return {
      ...base,
      tone: "warning",
      headline: "הריצה הצליחה, אבל אין נתוני מכירות",
      detail: "הצינור רץ בלי שגיאה ולא נטענו מכירות. כדאי לבדוק שהקבצים הגיעו מקומקס.",
    };
  }
  if (lagDays > MAX_NORMAL_LAG_DAYS) {
    return { ...base, tone: "warning", headline: "הנתונים בפיגור", detail: lagText(lagDays) };
  }
  return { ...base, tone: "positive", headline: "הנתונים מעודכנים", detail: lagText(lagDays) };
}

export type DataDomainRow = { key: string; label: string; through: string | null; behind: boolean };

/** עד איזה יום מגיע כל סוג נתונים. "מאחור" פירושו מוקדם מיום המכירות האחרון. */
export function dataDomains(status: DataStatusInput | null): DataDomainRow[] {
  const reference = status?.sales_through ?? null;
  const row = (key: string, label: string, through: string | null, compare: boolean): DataDomainRow => ({
    key,
    label,
    through,
    behind: compare && reference !== null && through !== null && daysBetween(through, reference) > 0,
  });
  return [
    row("sales", "מכירות", status?.sales_through ?? null, false),
    row("agent_sales", "מכירות לפי סוכן", status?.agent_sales_through ?? null, true),
    row("stock", "מלאי", status?.stock_through ?? null, true),
    // תעודות כניסה לא מגיעות כל יום, ולכן לא משווים אותן ליום המכירות.
    row("receipts", "תעודות כניסה", status?.receipts_through ?? null, false),
  ];
}

// ───────────────────────── הריצות האחרונות ─────────────────────────

export type IngestRunInput = {
  id: number;
  trigger_source: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  duration_seconds: number | null;
  business_date_from: string;
  business_date_to: string;
  failed_step: string | null;
  error_message: string | null;
  files_expected: number;
  files_pulled: number;
  rows_raw: number;
  rows_core: number;
  rows_failed: number;
};

export type IngestRunView = {
  id: number;
  startedAt: string;
  /** הצליחה, הצליחה חלקית, נכשלה, רצה עכשיו. */
  outcome: string;
  tone: StatusTone;
  /** כמה שורות נכנסו למערכת. null כשהריצה עוד רצה. */
  rows: number | null;
  /** מה שמאחורי "פרטים": לבעל העסק זה לא נדרש, למי שמתחזק כן. */
  details: Array<{ label: string; value: string }>;
  /** הודעת השגיאה כפי שנרשמה, בלי עיבוד. */
  rawError: string | null;
};

const RUN_TONES: Record<string, StatusTone> = { success: "positive", partial: "warning", failed: "danger", running: "neutral" };

const TRIGGER_LABELS: Record<string, string> = {
  cron: "הריצה הלילית",
  manual: "הפעלה ידנית",
  backfill: "השלמת ימים קודמים",
  upload: "העלאת קובץ",
};

const STEP_LABELS: Record<string, string> = {
  pull: "משיכת הקבצים מקומקס",
  raw: "קריאת הקבצים",
  core: "עיבוד הנתונים",
  mart: "חישוב הסיכומים למסכים",
};

/** משך במילים: "פחות מדקה", "3 דקות", "שעה ו-5 דקות". */
export function durationText(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 60) return "פחות מדקה";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "דקה" : `${minutes} דקות`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const hoursText = hours === 1 ? "שעה" : `${hours} שעות`;
  return rest === 0 ? hoursText : `${hoursText} ו-${rest === 1 ? "דקה" : `${rest} דקות`}`;
}

/**
 * ריצה אחת כפי שבעל העסק קורא אותה: מתי, איך נגמרה וכמה שורות נכנסו. שלב הכישלון,
 * הודעת השגיאה וספירות הקבצים עוברים ל"פרטים". formatDay ו-formatCount מגיעים
 * מהקורא (lib/format), כדי שהקובץ הזה יישאר בלי תלות.
 */
export function describeIngestRun(
  run: IngestRunInput,
  format: { day: (value: string) => string; count: (value: number) => string },
): IngestRunView {
  const running = run.status === "running";
  const details: Array<{ label: string; value: string }> = [];
  const push = (label: string, value: string | null) => {
    if (value) details.push({ label, value });
  };

  push("מה הפעיל אותה", TRIGGER_LABELS[run.trigger_source] ?? run.trigger_source);
  push(
    "הימים שנטענו",
    run.business_date_from === run.business_date_to
      ? format.day(run.business_date_from)
      : `${format.day(run.business_date_from)} עד ${format.day(run.business_date_to)}`,
  );
  push("משך", durationText(run.duration_seconds));
  push("קבצים", `${format.count(Number(run.files_pulled))} מתוך ${format.count(Number(run.files_expected))}`);
  push("שורות שנקראו מהקבצים", format.count(Number(run.rows_raw)));
  if (Number(run.rows_failed) > 0) push("שורות שנדחו", format.count(Number(run.rows_failed)));
  if (run.failed_step) push("השלב שנכשל", STEP_LABELS[run.failed_step] ?? run.failed_step);

  return {
    id: run.id,
    startedAt: run.started_at,
    outcome: runStatusLabel(run.status),
    tone: RUN_TONES[run.status] ?? "warning",
    rows: running ? null : Number(run.rows_core),
    details,
    rawError: run.error_message?.trim() || null,
  };
}
