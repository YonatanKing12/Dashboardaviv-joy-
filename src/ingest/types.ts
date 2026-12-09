/**
 * הטיפוסים של צינור הקליטה מקומקס.
 *
 * כל מפענח הוא פונקציה טהורה: טקסט של קובץ → שורות מטיפוס מוגדר + רשימת בעיות.
 * מספרי העמודות בהערות הם 1-based, כמו במסמכי המבנה (ראו README.md בתיקייה הזו).
 */

/** שורה גולמית כפי שהגיעה: מספר השורה הפיזי בקובץ (מ-1) והשדות בלי שום תיקון. */
export type RawLine = { lineNo: number; fields: string[] };

/**
 * בעיה בפענוח. `rejected` = השורה לא נכתבה ל-core. `warning` = השורה נכתבה,
 * אבל משהו בה תוקן או הושמט (למשל מחלקה לא מוכרת שהושארה ריקה).
 */
export type ParseIssue = {
  lineNo: number | null;
  severity: "rejected" | "warning";
  reason: string;
};

export type ParseResult<T> = {
  rows: T[];
  issues: ParseIssue[];
  /** שורות ריקות ושורות סיכום שסוננו. אלה אינן שגיאות. */
  skipped: number;
  /** כמה שורות לא ריקות היו בקובץ. */
  lineCount: number;
};

// ───────────────────────── קובצי אב ─────────────────────────

/** Prt.txt: כרטיס פריט. */
export type ProductRow = {
  lineNo: number;
  comaxItemId: number; // עמודה 1: המזהה הפנימי, זה שמופיע בכל קובצי התנועות
  itemCode: string | null; // עמודה 2: קוד מוצג או ברקוד
  name: string; // עמודה 3
  departmentId: number | null; // עמודה 5
  groupId: number | null; // עמודה 6: מזהה השורה ב-PrtGroups, לא הקוד המוצג
};

/** Store.txt: מחסנים. */
export type StoreRow = {
  lineNo: number;
  comaxStoreId: number; // המספר הפנימי. זה המספר שבקובצי המכירות
  comaxCode: number; // קוד המחסן כפי שמוצג בקומקס
  name: string;
};

/** Sochen.txt: סוכנים. זהות בלבד. */
export type AgentRow = {
  lineNo: number;
  comaxAgentId: number; // עמודה 1: מזהה פנימי (מופיע ב-KupaDoc_Header)
  comaxAgentCode: string | null; // עמודה 2: מספר הסוכן המוצג
  fullName: string; // עמודה 3
};

/** Departments.txt. */
export type DepartmentRow = { lineNo: number; comaxId: number; name: string };

/** PrtGroups.txt. */
export type ProductGroupRow = {
  lineNo: number;
  comaxId: number; // עמודה 1: מזהה השורה (זה מה שמופיע ב-Prt.txt)
  displayCode: string | null; // עמודה 2: הקוד המוצג
  name: string;
};

/** Suppliers.txt: ספקים. זהות בלבד; אין בקובץ אנשי קשר, והמפענח לא קורא שום עמודה אחרת. */
export type SupplierRow = {
  lineNo: number;
  comaxSupplierId: number; // עמודה 1: מזהה פנימי. זה המספר שב-Prt_Spk.txt
  comaxCode: number; // עמודה 2: מספר הספק כפי שמוצג בקומקס
  name: string; // עמודה 3
};

/** Prt_Spk.txt: איזה ספק מספק איזה פריט. */
export type ProductSupplierRow = {
  lineNo: number;
  comaxItemId: number; // עמודה 1: מזהה פנימי של הפריט
  comaxSupplierId: number; // עמודה 2: מזהה פנימי של הספק (עמודה 1 ב-Suppliers.txt)
  isPrimary: boolean; // עמודה 3: "כן" = הספק הראשי של הפריט
};

// ───────────────────────── קובצי תנועות ─────────────────────────

/** שורה מ-DailySales_{date}.txt. */
export type DailySaleRow = {
  lineNo: number;
  comaxStoreId: number; // עמודה 1: מספר פנימי מ-Store.txt (לא מ-Snif.txt)
  saleDate: string; // עמודה 2: YYYY-MM-DD
  comaxItemId: number; // עמודה 3
  qty: number; // עמודה 4, עם סימן
  revenue: number; // עמודה 5, עם סימן, נטו
};

/** מסמך קופה מ-KupaDoc_Header_{date}.txt. */
export type KupaHeaderRow = {
  lineNo: number;
  docId: number; // עמודה 1
  comaxStoreId: number; // עמודה 2: מספר פנימי מ-Store.txt
  saleDate: string; // עמודה 3
  netAmount: number | null; // עמודה 6
  comaxAgentId: number | null; // עמודה 13: מזהה פנימי מ-Sochen.txt. ריק או 0 = בלי סוכן
};

/** שורת מסמך קופה מ-KupaDoc_Lines_{date}.txt. */
export type KupaLineRow = {
  lineNo: number;
  lineId: number; // עמודה 1
  docId: number; // עמודה 2
  comaxItemId: number; // עמודה 4
  qty: number; // עמודה 5, עם סימן
  revenue: number; // עמודה 6, עם סימן
  discountPct: number | null; // עמודה 8: אחוז הנחה מהמחירון (לא רווח)
  listPrice: number | null; // עמודה 9
};

/** שורה מ-Prt_ItrotStore_{date}.txt: יתרת פריט במחסן. */
export type StockBalanceRow = {
  lineNo: number;
  comaxItemId: number; // עמודה 1: מזהה פנימי של הפריט
  comaxStoreId: number; // עמודה 2: מספר פנימי מ-Store.txt
  year: number; // עמודה 3
  month: number; // עמודה 4
  qty: number; // עמודה 5: היתרה, עם סימן
};

// ───────────────────────── שורות core ─────────────────────────

export type CostKind = "moving_avg" | "last_purchase" | "supplier_list";

/** שורה ל-core.sales_daily. cost ריק כשאין עלות ידועה. ריק אינו אפס. */
export type SalesDailyCoreRow = {
  sale_date: string;
  store_id: number;
  product_id: number;
  qty: number;
  revenue: number;
  cost: number | null;
  cost_kind: CostKind | null;
};

/** שורה ל-core.sale_lines. */
export type SaleLineCoreRow = {
  comax_doc_id: number;
  comax_line_id: number;
  sale_date: string;
  store_id: number;
  product_id: number;
  employee_id: number | null;
  qty: number;
  revenue: number;
  list_price: number | null;
  discount_pct: number | null;
  cost: number | null;
};

/** שורה ל-core.stock_daily. עלות ושווי ריקים: בקובץ היתרות אין עלות שאפשר לסמוך עליה. */
export type StockDailyCoreRow = {
  stock_date: string;
  store_id: number;
  product_id: number;
  qty: number;
  unit_cost: number | null;
  stock_value: number | null;
};

/** שורה ל-core.product_suppliers. */
export type ProductSupplierCoreRow = { product_id: number; supplier_id: number; is_primary: boolean };

export type UnitCost = { unitCost: number; kind: CostKind };
