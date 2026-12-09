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

// ───────────────────────── תעודות: כניסה, החזרה לספק, העברה ─────────────────────────

/** שורה מ-Doc270_Lines_{date}.txt: שורת תעודת כניסה. אין בה מחסן, ספק או תאריך. */
export type ReceiptLineRow = {
  lineNo: number;
  docNumber: number; // עמודה 1: מספר התעודה המוצג
  docLineNo: number; // עמודה 2: מספר השורה בתעודה
  comaxItemId: number; // עמודה 3
  qty: number; // עמודה 4, חיובית
  lineTotal: number; // עמודה 7: סכום השורה נטו (בלי מע"מ, אחרי הנחה)
  comaxDocId: number; // עמודה 11: המזהה הפנימי של התעודה
};

/** שורה מ-DailyBuy_{date}.txt: סך הכניסות של פריט למחסן ביום, נטו מהחזרות. */
export type DailyBuyRow = {
  lineNo: number;
  comaxStoreId: number; // עמודה 1
  buyDate: string; // עמודה 2
  comaxItemId: number; // עמודה 3
  qty: number; // עמודה 4, עם סימן
  value: number; // עמודה 5, עם סימן, נטו
  comaxSupplierId: number; // עמודה 6: מזהה פנימי של הספק. 0 = בלי ספק
};

/** כותרת מ-HechzerSpk_Header_{date}.txt: תעודת החזרה לספק. */
export type SupplierReturnHeaderRow = {
  lineNo: number;
  docNumber: number; // עמודה 1
  docDate: string; // עמודה 2
  comaxSupplierId: number; // עמודה 3: מזהה פנימי של הספק
  comaxStoreId: number; // עמודה 4
};

/** שורה מ-HechzerSpk_Lines_{date}.txt. הכמות והסכום עם סימן: שליליים בהחזרה. */
export type SupplierReturnLineRow = {
  lineNo: number;
  docNumber: number; // עמודה 1
  docLineNo: number; // עמודה 2
  comaxItemId: number; // עמודה 3
  qty: number; // עמודה 4
  lineTotal: number; // עמודה 7
};

/** כותרת מ-Doc470_Header_{date}.txt: תעודת העברה בין מחסנים. */
export type TransferHeaderRow = {
  lineNo: number;
  docNumber: number; // עמודה 1
  docDate: string; // עמודה 2
  fromComaxStoreId: number; // עמודה 4: המחסן שממנו יצאה הסחורה
  toComaxStoreId: number; // עמודה 5: המחסן שקיבל אותה
  comaxDocId: number; // עמודה 8: המזהה הפנימי של התעודה
};

/** שורה מ-Doc470_Lines_{date}.txt. */
export type TransferLineRow = {
  lineNo: number;
  docNumber: number; // עמודה 1
  docLineNo: number; // עמודה 2
  comaxItemId: number; // עמודה 3
  qty: number; // עמודה 4, עם סימן
  comaxDocId: number; // עמודה 10
};

export type ReceiptKind = "receipt" | "supplier_return";

/** תעודה שלמה ל-core.receipts ול-core.receipt_lines. */
export type ReceiptDocCore = {
  comax_doc_type: string;
  comax_doc_id: number;
  doc_number: string;
  kind: ReceiptKind;
  supplier_id: number;
  store_id: number;
  received_on: string;
  total_cost: number;
  lines: { line_no: number; product_id: number; qty: number; unit_cost: number }[];
};

/** שורה ל-core.transfers. */
export type TransferCoreRow = {
  comax_doc_id: number;
  line_no: number;
  transfer_date: string;
  from_store_id: number;
  to_store_id: number;
  product_id: number;
  qty: number;
};

/** שורה ל-core.product_suppliers. */
export type ProductSupplierCoreRow = { product_id: number; supplier_id: number; is_primary: boolean };

export type UnitCost = { unitCost: number; kind: CostKind };

/** PriceListsItems: שורה של פריט במחירון אחד. */
export type PriceListItemRow = {
  lineNo: number;
  listId: number; // עמודה 1
  comaxItemId: number; // עמודה 2
  priceDate: string; // עמודה 3, YYYY-MM-DD
  price: number; // עמודה 4 (ועמודה 5 זהה לה)
};

/** מאיפה שורת עלות: המחירון "קנייה אחרונה", או שורת תעודת כניסה. */
export type CostSource = "price_list" | "receipt";

/** שורה ל-core.product_costs. הסוג, היום והמקור עוברים כפרמטרים של הכתיבה. */
export type ProductCostCoreRow = { product_id: number; unit_cost: number };
