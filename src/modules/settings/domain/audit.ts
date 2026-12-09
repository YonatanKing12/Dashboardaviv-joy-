/**
 * יומן הביקורת: מי עשה מה ומתי. צפייה בלבד, לבעלים.
 *
 * הכללים העסקיים, ומאיפה הם באים:
 * 1. היומן נכתב בשתי דרכים (DATA_MODEL 3.3): פעולה עסקית מפעולת שרת, עם משפט בעברית,
 *    וטריגר שרושם כל הוספה, שינוי ומחיקה בטבלאות של כסף, שכר והרשאות. לכן שינוי אחד
 *    במסך נרשם פעמיים: פעם כפעולה ופעם כשינוי ברשומה. שתי השורות נשארות ביומן;
 *    התצוגה מסתירה כברירת מחדל את שורת הטריגר כשיש לידה שורת פעולה (hideEchoRows),
 *    ואפשר להציג הכול.
 * 2. שורה בלי מבצע נכתבה על ידי המערכת עצמה (הצינור הלילי או סקריפט), לא על ידי אדם.
 * 3. היומן אינו ניתן לשינוי או למחיקה (טריגר audit_log_immutable). המסך לא מציע זאת.
 * 4. בחירה של המודול: הרשימה לא מציגה את תוכן הרשומה לפני ואחרי, כי הוא כולל סכומי שכר
 *    וכספים. היא מציגה מי, מתי, איזו פעולה ועל איזה תחום.
 */
export type AuditLike = {
  actor_id: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  summary: string | null;
};

export const ACTION_FILTERS = [
  { value: "all", label: "כל הפעולות" },
  { value: "business", label: "פעולות במסכים" },
  { value: "insert", label: "הוספה" },
  { value: "update", label: "שינוי" },
  { value: "delete", label: "מחיקה" },
] as const;

export type ActionFilter = (typeof ACTION_FILTERS)[number]["value"];

/** הערכים שהטריגר כותב בעמודת action. כל ערך אחר הוא פעולה עסקית. */
export const ROW_ACTIONS = ["INSERT", "UPDATE", "DELETE"] as const;

export function isActionFilter(value: unknown): value is ActionFilter {
  return typeof value === "string" && ACTION_FILTERS.some((f) => f.value === value);
}

/** מבצע מיוחד בסינון: שורות שהמערכת כתבה בעצמה. */
export const SYSTEM_ACTOR = "system";

export type AuditFilters = {
  /** מזהה משתמש, SYSTEM_ACTOR, או null לכולם. */
  actor: string | null;
  action: ActionFilter;
  page: number;
  /** להציג גם שורות "שינוי של רשומה" שיש לידן שורת פעולה. ברירת המחדל: להסתיר. */
  showAll: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** קורא את הסינון מהכתובת. ערך לא תקין מתעלמים ממנו, לא נכשלים. */
export function parseAuditFilters(params: { who?: string; kind?: string; page?: string; all?: string }): AuditFilters {
  const who = params.who?.trim() ?? "";
  const page = Number(params.page);
  return {
    actor: who === SYSTEM_ACTOR ? SYSTEM_ACTOR : UUID.test(who) ? who.toLowerCase() : null,
    action: isActionFilter(params.kind) ? params.kind : "all",
    page: Number.isInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
    showAll: params.all === "1",
  };
}

/** הכתובת של עמוד ביומן עם הסינון הנוכחי. */
export function auditHref(basePath: string, filters: AuditFilters, page: number): string {
  const query = new URLSearchParams();
  if (filters.actor) query.set("who", filters.actor);
  if (filters.action !== "all") query.set("kind", filters.action);
  if (filters.showAll) query.set("all", "1");
  if (page > 1) query.set("page", String(page));
  const text = query.toString();
  return text ? `${basePath}?${text}` : basePath;
}

/** כמה שניות לכל היותר בין שורת הפעולה לשורת הטריגר של אותו שינוי. */
export const ECHO_WINDOW_SECONDS = 10;

type EchoCandidate = { actor_id: string | null; action: string; entity: string; occurred_at: string };

/**
 * מסתיר את ההד של הטריגר: שורת "שינוי של רשומה" שנכתבה על ידי אותו אדם, באותה טבלה,
 * עד עשר שניות משורת פעולה עם משפט. זה אותו שינוי, פעם שנייה.
 *
 * למה בלי להשוות את מזהה הרשומה: פעולה אחת יכולה לגעת בכמה רשומות (ייבוא שיקים כותב
 * מאות שורות, שמירת הגדרות כותבת ארבע), ולשורת הפעולה יש מזהה אחד או מזהה אחר לגמרי.
 * המחיר: שינוי אחר של אותו אדם באותה טבלה באותן שניות, שאין לו שורת פעולה משלו,
 * יוסתר גם הוא. לכן יש "הצגת הכול", והמסך אומר כמה שורות הוסתרו.
 *
 * שורה של המערכת (בלי מבצע) אינה מוסתרת, וגם לא שורת טריגר שאין לידה שורת פעולה:
 * יש מסכים שכותבים רק דרך הטריגר, והשורה הזאת היא הרישום היחיד שלהם.
 * ההשוואה היא בתוך העמוד שנטען; זוג שנחצה בין שני עמודים יופיע בשניהם.
 */
export function hideEchoRows<T extends EchoCandidate>(rows: readonly T[]): { rows: T[]; hidden: number } {
  const business = rows
    .filter((row) => !isRowAction(row.action) && row.actor_id !== null)
    .map((row) => ({ actor: row.actor_id, entity: row.entity, at: Date.parse(row.occurred_at) }));
  const visible = rows.filter((row) => {
    if (!isRowAction(row.action) || row.actor_id === null) return true;
    const at = Date.parse(row.occurred_at);
    return !business.some(
      (b) => b.actor === row.actor_id && b.entity === row.entity && Math.abs(b.at - at) <= ECHO_WINDOW_SECONDS * 1000,
    );
  });
  return { rows: visible, hidden: rows.length - visible.length };
}

/** האם התצוגה מסתירה הדים: רק כשלא ביקשו הכול, ולא סיננו במפורש לשורות הטריגר. */
export function hidesEchoes(filters: Pick<AuditFilters, "showAll" | "action">): boolean {
  return !filters.showAll && (filters.action === "all" || filters.action === "business");
}

const AREAS: ReadonlyArray<[prefix: string, label: string]> = [
  ["app.app_users", "משתמשים והרשאות"],
  ["core.stores", "סניפים ומחסנים"],
  ["core.employees", "עובדים"],
  ["app.settings", "הגדרות"],
  ["app.checks", "שיקים"],
  ["app.check_import", "ייבוא שיקים"],
  ["app.supplier_invoices", "חשבוניות ספקים"],
  ["app.supplier_ledger", "כרטסת ספקים"],
  ["app.supplier_settings", "תנאי ספקים"],
  ["app.payroll", "שכר"],
  ["app.bonus", "כללי בונוס"],
  ["app.employee_pay", "תעריפי שכר"],
  ["app.employee_period", "מדדי עובדים"],
  ["app.store_period", "מדדי סניפים"],
  ["app.daily_targets", "יעדים יומיים"],
  ["app.cellcom_commission", "עמלת סלקום"],
  ["app.cellcom", "סלקום"],
  ["app.purchase_orders", "הזמנות רכש"],
  ["app.receipt_decisions", "החלטות על קליטות"],
  ["app.receipt_overrides", "תאריכי החזרה"],
];

/** התחום שהרשומה שייכת אליו, במילים של המשתמש. */
export function auditArea(entity: string): string {
  return AREAS.find(([prefix]) => entity.startsWith(prefix))?.[1] ?? "נתונים אחרים";
}

const ROW_VERBS: Record<string, string> = { INSERT: "הוספה", UPDATE: "שינוי", DELETE: "מחיקה" };

export function isRowAction(action: string): boolean {
  return (ROW_ACTIONS as readonly string[]).includes(action);
}

/** מה נעשה, במשפט אחד. לפעולה עסקית זה המשפט שנרשם; לשינוי ברשומה זה הפועל והתחום. */
export function auditWhat(row: AuditLike): string {
  const summary = row.summary?.trim();
  if (summary) return summary;
  const area = auditArea(row.entity);
  const verb = ROW_VERBS[row.action];
  return verb ? `${verb} של רשומה: ${area}` : `פעולה: ${area}`;
}

/** מי עשה. */
export function auditWho(row: AuditLike, names: ReadonlyMap<string, string>): string {
  if (row.actor_id === null) return "המערכת, אוטומטית";
  return names.get(row.actor_id) ?? "משתמש שכבר לא קיים";
}

export type AuditKindLabel = { label: string; tone: "neutral" | "danger" | "positive" };

export function auditKind(action: string): AuditKindLabel {
  if (action === "DELETE") return { label: "מחיקה", tone: "danger" };
  if (action === "INSERT") return { label: "הוספה", tone: "neutral" };
  if (action === "UPDATE") return { label: "שינוי", tone: "neutral" };
  return { label: "פעולה", tone: "positive" };
}
