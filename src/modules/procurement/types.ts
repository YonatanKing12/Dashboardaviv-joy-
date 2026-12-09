/**
 * טיפוסי השורות של מודול הרכש, כתובים ידנית לפי קובצי ההגירה:
 * mart.product_overview (0013 + 0015, is_pseudo: 0019), app.purchase_orders, app.purchase_order_lines,
 * app.product_settings, app.supplier_offers (0011), app.settings (0007).
 * וגם הטיפוסים שהמסכים מקבלים מ-queries.ts.
 */
import type { ProcurementSettings } from "./domain/settings";
import type { OrderTotal, StuckLine, StuckTotals, SuggestionLine, SupplierSummary } from "./domain/suggestions";

/** mart.product_overview: העמודות שהמודול קורא. numeric מגיע כמספר או כמחרוזת, ולכן עוברים דרך Number. */
export type ProductOverviewRow = {
  product_id: number;
  product_name: string;
  item_code: string | null;
  department_name: string | null;
  product_is_active: boolean;
  stock_qty: number | string;
  stock_value: number | string | null;
  sold_30d: number | string;
  sold_60d: number | string;
  sold_90d: number | string;
  last_sale_date: string | null;
  first_receipt_date: string | null;
  last_unit_cost: number | string | null;
  last_supplier_id: number | null;
  last_supplier_name: string | null;
  /** פריט חשבונאי שאינו סחורה (למשל טרייד-אין). מסונן בשאילתה, ולכן תמיד false במה שמגיע. */
  is_pseudo: boolean;
};

export type OrderStatus = "draft" | "sent" | "received" | "canceled";

export type PurchaseOrderRow = {
  id: number;
  supplier_id: number;
  status: OrderStatus;
  horizon_days: number | null;
  notes: string | null;
  sent_at: string | null;
  created_at: string;
};

export type PurchaseOrderLineRow = {
  order_id: number;
  product_id: number;
  suggested_qty: number | string | null;
  qty: number | string;
  unit_cost: number | string | null;
};

export type SupplierOfferRow = {
  id: number;
  product_id: number;
  supplier_id: number | null;
  supplier_name: string | null;
  unit_cost: number | string;
  offered_on: string;
  notes: string | null;
};

export type SettingRow = {
  key: string;
  value_number: number | string | null;
  label: string;
  unit: string | null;
  min_value: number | string | null;
  max_value: number | string | null;
};

/** תוצאה של פעולת שרת. ההודעה בעברית, מוכנה להצגה. */
export type ActionResult<T = unknown> = ({ ok: true } & T) | { ok: false; message: string };

/** הערות שהמסך מציג מתחת לתשובה: הגדרות חסרות, או נתונים שלא נטענו במלואם. */
export type DataNotes = {
  missingSettings: string[];
  /** נטענו רק חלק מהפריטים (תקרת בטיחות). המסך חייב לומר זאת. */
  truncated: boolean;
};

export type SuppliersToOrderData = {
  suppliers: SupplierSummary[];
  page: number;
  pages: number;
  totalSuppliers: number;
  totalItems: number;
  urgentItems: number;
  totalAmount: number | null;
  linesWithoutCost: number;
  settings: ProcurementSettings;
  notes: DataNotes;
};

export type OfferView = {
  id: number;
  productId: number;
  supplierName: string;
  unitCost: number;
  offeredOn: string;
  notes: string | null;
};

export type SupplierSuggestionData = {
  supplierId: number | null;
  supplierName: string;
  lines: SuggestionLine[];
  offers: OfferView[];
  settings: ProcurementSettings;
  notes: DataNotes;
};

export type OrderSummary = {
  id: number;
  supplierName: string;
  status: OrderStatus;
  createdAt: string;
  total: OrderTotal;
};

export type OrdersData = {
  orders: OrderSummary[];
  page: number;
  pages: number;
  total: number;
};

export type OrderLineView = {
  productId: number;
  name: string;
  itemCode: string | null;
  qty: number;
  suggestedQty: number | null;
  unitCost: number | null;
};

export type OrderDetail = {
  id: number;
  supplierName: string;
  status: OrderStatus;
  createdAt: string;
  sentAt: string | null;
  horizonDays: number | null;
  notes: string | null;
  lines: OrderLineView[];
  total: OrderTotal;
};

export type StuckData = {
  lines: StuckLine[];
  page: number;
  pages: number;
  totals: StuckTotals;
  settings: ProcurementSettings;
  notes: DataNotes;
};

export type SettingView = {
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  value: number;
  /** ההגדרה לא קיימת במסד, והערך המוצג הוא הערך הרגיל. */
  isMissing: boolean;
  options: number[] | null;
};

export type SettingsData = {
  fields: SettingView[];
  canEdit: boolean;
};

/** פריט שסומן "לא להזמין יותר", לרשימה שממנה מחזירים אותו להצעות. */
export type ExcludedProductView = {
  productId: number;
  name: string;
  itemCode: string | null;
  reason: string | null;
  /** מתי סומן (או עודכן לאחרונה). */
  updatedAt: string | null;
};

export type ExcludedData = {
  items: ExcludedProductView[];
  /** יש יותר פריטים מסומנים ממה שמוצג. */
  truncated: boolean;
};
