/**
 * סידור רשימת ההעברות לתצוגה: סינון, קיבוץ לפי יעד, סיכום ודפדוף.
 * טהור, כדי שהמסך החי, הדוח השמור והתצוגה המקדימה יסדרו בדיוק אותו דבר.
 *
 * למה מקבצים לפי יעד ולא לפי מקור: כמעט כל ההעברות יוצאות ממקום אחד,
 * המחסן המרכזי, ומי שאוסף שם סחורה מכין משלוח נפרד לכל סניף. קיבוץ לפי
 * מקור היה נותן קבוצה אחת ענקית. המקור מופיע בכל שורה.
 *
 * הסדר בתוך יעד: קודם מה שמתחת למינימום, אחר כך לפי שם הפריט. שורה שסומנה
 * "בוצע" נשארת במקומה, כדי שהרשימה לא תקפוץ למי שעובד איתה.
 */
import type { StoreInfo, TransferLine } from "../types";

export const PAGE_SIZE = 60;

export type TransferFilters = {
  /** סניף: מציג העברות שהוא מקבל או שולח. */
  storeId?: number | null;
  departmentId?: number | null;
};

export type TransferGroup = {
  store: StoreInfo;
  /** סיכום כל היעד אחרי הסינון, לא רק העמוד הנוכחי. */
  lineCount: number;
  units: number;
  doneCount: number;
  /** השורות של היעד שנמצאות בעמוד הנוכחי. */
  lines: TransferLine[];
};

export type TransferView = {
  lineCount: number;
  units: number;
  doneCount: number;
  /** שורות שממלאות חוסר מתחת למינימום. null כשהמידע לא נשמר (דוח שמור). */
  urgentCount: number | null;
  destinationCount: number;
  groups: TransferGroup[];
  page: number;
  pageCount: number;
};

const UNKNOWN_ORDER = Number.MAX_SAFE_INTEGER;

export function filterLines(lines: TransferLine[], filters: TransferFilters): TransferLine[] {
  return lines.filter(
    (line) =>
      (filters.storeId == null || line.toStoreId === filters.storeId || line.fromStoreId === filters.storeId) &&
      (filters.departmentId == null || line.departmentId === filters.departmentId),
  );
}

export function buildTransferView(
  allLines: TransferLine[],
  stores: StoreInfo[],
  filters: TransferFilters = {},
  page = 1,
  pageSize = PAGE_SIZE,
): TransferView {
  const storeById = new Map(stores.map((s) => [s.id, s]));
  const storeOf = (id: number): StoreInfo =>
    storeById.get(id) ?? { id, name: `מחסן ${id}`, role: "excluded", order: UNKNOWN_ORDER };

  const lines = filterLines(allLines, filters).sort((a, b) => {
    const sa = storeOf(a.toStoreId);
    const sb = storeOf(b.toStoreId);
    return (
      sa.order - sb.order ||
      sa.id - sb.id ||
      Number((b.toMinQty ?? 0) > 0) - Number((a.toMinQty ?? 0) > 0) ||
      a.productName.localeCompare(b.productName, "he") ||
      a.productId - b.productId ||
      a.fromStoreId - b.fromStoreId
    );
  });

  const totals = new Map<number, { lineCount: number; units: number; doneCount: number }>();
  for (const line of lines) {
    let t = totals.get(line.toStoreId);
    if (!t) totals.set(line.toStoreId, (t = { lineCount: 0, units: 0, doneCount: 0 }));
    t.lineCount += 1;
    t.units += line.qty;
    if (line.done) t.doneCount += 1;
  }

  const pageCount = Math.max(1, Math.ceil(lines.length / pageSize));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pageCount);
  const groups: TransferGroup[] = [];
  for (const line of lines.slice((current - 1) * pageSize, current * pageSize)) {
    let group = groups[groups.length - 1];
    if (!group || group.store.id !== line.toStoreId) {
      group = { store: storeOf(line.toStoreId), ...totals.get(line.toStoreId)!, lines: [] };
      groups.push(group);
    }
    group.lines.push(line);
  }

  const hasUrgency = lines.some((l) => l.toMinQty !== null);
  return {
    lineCount: lines.length,
    units: lines.reduce((sum, l) => sum + l.qty, 0),
    doneCount: lines.filter((l) => l.done).length,
    urgentCount: hasUrgency ? lines.filter((l) => (l.toMinQty ?? 0) > 0).length : null,
    destinationCount: totals.size,
    groups,
    page: current,
    pageCount,
  };
}

/** מחבר את תוצאת החישוב עם שמות הפריטים, לשורות מוכנות לתצוגה. */
export function toTransferLines(
  transfers: Array<{
    productId: number;
    fromStoreId: number;
    toStoreId: number;
    qty: number;
    toMinQty: number;
    toStockBefore: number;
    toMin: number;
  }>,
  products: ReadonlyMap<number, { name: string; itemCode: string | null; departmentId: number | null }>,
): TransferLine[] {
  return transfers.map((t) => {
    const product = products.get(t.productId);
    return {
      key: `${t.productId}:${t.fromStoreId}:${t.toStoreId}`,
      lineId: null,
      productId: t.productId,
      productName: product?.name ?? `פריט ${t.productId}`,
      itemCode: product?.itemCode ?? null,
      departmentId: product?.departmentId ?? null,
      fromStoreId: t.fromStoreId,
      toStoreId: t.toStoreId,
      qty: t.qty,
      toMinQty: t.toMinQty,
      toStockBefore: t.toStockBefore,
      toMin: t.toMin,
      done: false,
    };
  });
}
