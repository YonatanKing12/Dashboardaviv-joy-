/**
 * טיפוסי השורות של מודול קליטות, כתובים ידנית מול קובצי ההגירה:
 *   app.receipt_alerts      supabase/migrations/20261209000015_views.sql
 *   app.receipt_decisions   supabase/migrations/20261209000012_app_receipts.sql
 *   app.receipt_overrides   supabase/migrations/20261209000012_app_receipts.sql
 *   app.settings            supabase/migrations/20261209000007_app_settings.sql
 *   mart.product_store_stats, mart.stores   20261209000013 / 20261209000015
 * אם שם עמודה משתנה בהגירה, מעדכנים כאן ובמיפוי שב-domain/receipt-status.ts.
 */

export type DecisionAction = "return_to_supplier" | "discount" | "transfer" | "keep";
export type DecisionExecution = "pending" | "done" | "canceled";

/** שורה מ-app.receipt_alerts. עמודות שתלויות בהגדרה יוצאות NULL כשההגדרה חסרה. */
export type ReceiptAlertRow = {
  receipt_line_id: number;
  receipt_id: number;
  doc_number: string | null;
  supplier_id: number;
  supplier_name: string;
  store_id: number;
  store_name: string;
  product_id: number;
  product_name: string;
  item_code: string | null;
  received_on: string;
  unit_cost: number;
  qty_received: number;
  qty_sold: number;
  qty_remaining: number;
  remaining_value: number;
  last_sale_date: string | null;
  as_of_date: string;
  deadline_overridden: boolean;
  return_deadline: string | null;
  alert_from: string | null;
  days_left: number | null;
  above_cost_threshold: boolean | null;
  decision_id: number | null;
  decision_action: DecisionAction | null;
  decision_execution: DecisionExecution | null;
  decision_by: string | null;
  decision_at: string | null;
};

export const RECEIPT_ALERT_COLUMNS =
  "receipt_line_id, receipt_id, doc_number, supplier_id, supplier_name, store_id, store_name, " +
  "product_id, product_name, item_code, received_on, unit_cost, qty_received, qty_sold, qty_remaining, " +
  "remaining_value, last_sale_date, as_of_date, deadline_overridden, return_deadline, alert_from, days_left, " +
  "above_cost_threshold, decision_id, decision_action, decision_execution, decision_by, decision_at";

/** העמודות של app.receipt_decisions שאינן ב-view. */
export type ReceiptDecisionRow = {
  id: number;
  receipt_line_id: number;
  action: DecisionAction;
  qty: number | null;
  target_store_id: number | null;
  note: string | null;
  execution: DecisionExecution;
  created_by: string | null;
  created_at: string;
};

export type SettingRow = {
  key: string;
  value_number: number | null;
  label: string;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
};

export type StoreRow = {
  id: number;
  name: string;
  short_name: string | null;
  kind: string;
  is_active: boolean;
  display_order: number;
};

export type ProductStoreStatsRow = {
  product_id: number;
  store_id: number;
  stock_qty: number;
  sold_30d: number;
  sold_90d: number;
};

export type UserDirectoryRow = { user_id: string; display_name: string | null };

/** התוצאה של כל פעולת שרת. ההודעה בעברית ומיועדת למשתמש. */
export type ActionResult = { ok: true } | { ok: false; message: string };
