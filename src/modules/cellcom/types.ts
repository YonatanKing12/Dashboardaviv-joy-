/**
 * טיפוסי השורות של מודול סלקום, כתובים ידנית לפי
 * supabase/migrations/20261209000010_app_cellcom.sql ו-20261209000015_views.sql.
 * שינוי בעמודה במסד מתעדכן כאן.
 */

/** app.cellcom_models */
export type CellcomModelRow = {
  key: string;
  label: string;
  sale_price: number | null;
  is_active: boolean;
  sort_order: number;
};

/** app.cellcom_model_aliases */
export type CellcomAliasRow = {
  alias_key: string;
  model_key: string;
  note: string | null;
};

/** app.cellcom_sales */
export type CellcomSaleRow = {
  id: number;
  sale_date: string;
  store_id: number;
  employee_id: number;
  model_key: string | null;
  model_text: string;
  amount: number;
  serial: string | null;
  payment_type: string | null;
  status: "active" | "void";
  void_reason: string | null;
  created_at: string;
};

/** app.cellcom_commission_rates */
export type CellcomRateRow = {
  valid_from: string;
  amount_per_unit: number;
  note: string | null;
};

/** app.cellcom_stock_snapshots */
export type CellcomSnapshotRow = {
  id: number;
  snapshot_date: string;
  source_file: string;
  total_qty: number;
  total_value: number;
  created_at: string;
};

/** app.cellcom_stock_items */
export type CellcomStockItemRow = {
  id: number;
  snapshot_id: number;
  store_id: number;
  sku: string;
  item_name: string;
  model_key: string | null;
  qty: number;
  unit_price: number;
};

/** app.cellcom_yearly (0023): מכירות פעילות לשנה ולסניף. commission ו-units_without_rate ריקים למי שאינו בעלים. */
export type CellcomYearlyRow = {
  year: number;
  store_id: number;
  units: number;
  amount: number;
  commission: number | null;
  units_without_rate: number | null;
};

/** app.cellcom_monthly_by_agent (0023): מכירות פעילות לחודש, סניף וסוכן. */
export type CellcomMonthlyAgentRow = {
  month: string;
  store_id: number;
  employee_id: number;
  units: number;
  amount: number;
  commission: number | null;
  units_without_rate: number | null;
  active_days: number;
  sale_days: string[];
};

/** app.cellcom_sales_since_snapshot (0023): מכירות פעילות אחרי תאריך הצילום האחרון, לפי מחסן ודגם. */
export type CellcomSalesSinceRow = {
  snapshot_id: number;
  snapshot_date: string;
  store_id: number;
  model_key: string | null;
  units: number;
};

/** app.cellcom_distributor_credits_yearly (0027): הודעות הזיכוי המאושרות מהמפיץ, לשנה. בעלים בלבד. */
export type CellcomDistributorCreditsRow = {
  year: number;
  supplier_id: number;
  documents: number;
  amount: number;
  last_credit_date: string | null;
};

/** mart.stores (חלקי) */
export type StoreRow = {
  id: number;
  comax_code: number;
  name: string;
  short_name: string | null;
  kind: string;
  is_sales_point: boolean;
  parent_store_id: number | null;
  is_active: boolean;
  display_order: number;
};

/** mart.employees (חלקי) */
export type EmployeeRow = {
  id: number;
  full_name: string;
  store_id: number | null;
  is_active: boolean;
};

/** תוצאה של פעולת שרת. */
export type ActionResult<T = unknown> = ({ ok: true } & T) | { ok: false; message: string };

/** שם ומזהה, לבוררים ולתצוגה. */
export type Named = { id: number; name: string };

/** דגם כפי שהטופס של הסוכן מקבל אותו. */
export type SaleFormModel = { key: string; label: string; salePrice: number | null };
