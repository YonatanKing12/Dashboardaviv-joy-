/**
 * טיפוסי המודול. טיפוסי השורות נכתבו ידנית לפי קובצי ההגירה:
 *   mart.stores, mart.departments, mart.products, mart.product_store_overview (0015_views)
 *   mart.data_status (0013_mart_tables)
 *   app.store_minmax_defaults, app.item_minmax, app.transfer_reports,
 *   app.transfer_report_lines (0011_app_warehouse_procurement)
 */
import type { MinMax, StoreRole } from "./domain/transfers";

// ───────────── שורות מהמסד ─────────────

export type StoreRow = {
  id: number;
  comax_code: number;
  name: string;
  short_name: string | null;
  kind: string;
  counts_in_inventory: boolean;
  is_sales_point: boolean;
  parent_store_id: number | null;
  is_active: boolean;
  display_order: number;
};

export type DepartmentRow = { id: number; name: string };

export type ProductRow = {
  id: number;
  item_code: string | null;
  name: string;
  department_id: number | null;
  department_name: string | null;
};

/** numeric מגיע מ-PostgREST כמספר או כמחרוזת, לפי הגודל. */
export type StockOverviewRow = {
  product_id: number;
  store_id: number;
  stock_qty: number | string;
  product_name: string;
  item_code: string | null;
  department_id: number | null;
};

export type StoreDefaultRow = { store_id: number; min_qty: number; max_qty: number };
export type ItemMinMaxRow = { product_id: number; store_id: number; min_qty: number; max_qty: number };

export type TransferReportRow = {
  id: number;
  title: string | null;
  department_id: number | null;
  stock_date: string;
  is_starred: boolean;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type TransferReportLineRow = {
  id: number;
  report_id: number;
  product_id: number;
  from_store_id: number;
  to_store_id: number;
  suggested_qty: number;
  qty: number;
  is_removed: boolean;
  /**
   * חסר בסכמה. סימון "בוצע" דורש את העמודה הזאת (ראה README של המודול).
   * השורות נקראות ב-select("*"), ולכן הקריאה עובדת גם לפני שהעמודה נוספת.
   */
  done_at?: string | null;
};

// ───────────── מה שהמסכים מקבלים ─────────────

export type StoreInfo = {
  id: number;
  name: string;
  role: StoreRole;
  order: number;
};

export type Option = { id: number; name: string };

/** שורת העברה אחת, מוכנה לתצוגה. משמשת גם את החישוב החי וגם דוח שמור. */
export type TransferLine = {
  key: string;
  /** מזהה השורה בדוח שמור. null בחישוב חי, שעוד לא נשמר. */
  lineId: number | null;
  productId: number;
  productName: string;
  itemCode: string | null;
  departmentId: number | null;
  fromStoreId: number;
  toStoreId: number;
  qty: number;
  /** כמה מהכמות נדרש כדי להגיע למינימום. null בדוח שמור (לא נשמר במסד). */
  toMinQty: number | null;
  /** מלאי היעד ורמת המינימום בזמן החישוב. null בדוח שמור. */
  toStockBefore: number | null;
  toMin: number | null;
  done: boolean;
};

export type ReportSummary = {
  id: number;
  title: string | null;
  stockDate: string;
  createdAt: string;
  createdByName: string | null;
  departmentName: string | null;
  lineCount: number;
  doneCount: number;
};

// ───────────── מסך המינימום והמקסימום ─────────────

export type ProductMinMax = {
  product: ProductRow;
  /** לכל מחסן משתתף: המלאי, ההגדרה של הפריט אם יש, וברירת המחדל. */
  stores: Array<{
    store: StoreInfo;
    stock: number | null;
    override: MinMax | null;
    fallback: MinMax | null;
  }>;
};

export type OverrideListItem = {
  productId: number;
  productName: string;
  itemCode: string | null;
  storeId: number;
  min: number;
  max: number;
};

export type MinMaxScreenData = {
  query: string;
  results: ProductRow[] | null;
  selected: ProductMinMax | null;
  overrides: OverrideListItem[];
  overrideCount: number;
  page: number;
  pageCount: number;
};

export type ActionResult<Extra extends object = object> =
  | ({ ok: true } & Extra)
  | { ok: false; message: string };

export type SaveReportAction = (input: { departmentId: number | null }) => Promise<ActionResult<{ id: number }>>;
export type SetLineDoneAction = (input: { lineId: number; done: boolean }) => Promise<ActionResult>;
export type DeleteReportAction = (input: { reportId: number }) => Promise<ActionResult>;
export type SaveMinMaxAction = (input: {
  storeId: number;
  productId: number | null;
  min: number;
  max: number;
}) => Promise<ActionResult>;
export type RemoveMinMaxAction = (input: { storeId: number; productId: number | null }) => Promise<ActionResult>;
