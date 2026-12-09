/**
 * כתיבה ליומן הביקורת (ARCHITECTURE סעיף 5.5).
 *
 * כל פעולת שרת שמשנה כסף, שכר או הרשאות קוראת לזה אחרי הכתיבה:
 *
 *   await writeAudit(supabase, {
 *     action: "check.create",
 *     entity: "app.checks",
 *     entityId: String(row.id),
 *     summary: "שיק ידני נוסף",
 *   });
 *
 * הפונקציה במסד (app.write_audit) קובעת בעצמה מי המשתמש ומתי, לפי ה-session.
 * כישלון ברישום מפיל את הפעולה: פעולה רגישה בלי רישום לא נחשבת שהצליחה.
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

export type AuditEntry = {
  /** פועל קצר באנגלית, בצורת entity.verb. למשל "payroll.close". */
  action: string;
  /** שם הטבלה המלא. למשל "app.checks". */
  entity: string;
  entityId?: string;
  /** משפט אחד בעברית שבעל המערכת יבין. בלי סכומי שכר ובלי קודי גישה. */
  summary?: string;
  meta?: Record<string, string | number | boolean | null>;
};

export async function writeAudit(supabase: SupabaseClient, entry: AuditEntry): Promise<void> {
  const { error } = await supabase.schema("app").rpc("write_audit", {
    p_action: entry.action,
    p_entity: entry.entity,
    p_entity_id: entry.entityId ?? null,
    p_summary: entry.summary ?? null,
    p_meta: entry.meta ?? null,
  });
  if (error) {
    throw new Error(`רישום ביומן הביקורת נכשל: ${error.message}`);
  }
}
