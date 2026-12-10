/**
 * קריאות מהמסד של מודול קליטות. שרת בלבד.
 *
 * כל פונקציה מיוצאת מתחילה בשומר, קוראת דרך הלקוח של המשתמש (כפוף ל-RLS),
 * ומחזירה נתונים מוכנים לתצוגה. המצב של כל שורה נקבע ב-domain/receipt-status.ts;
 * כאן רק מסננים בגסות כדי לא למשוך שורות מיותרות.
 *
 * אף שאילתה כאן לא הורצה מול מסד. שמות העמודות צמודים לקובצי ההגירה (ראו types.ts).
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModule } from "@/lib/auth";
import { readAll, readAllByIds } from "@/lib/supabase/read-all";
import { createServerSupabase } from "@/lib/supabase/server";
import { rankTransferTargets, type StoreInfo, type StoreSales, type TransferTarget } from "./domain/decision";
import { takeWholeReceipts } from "./domain/receipt-groups";
import { sortByUrgency, sortStuck, toReceiptLine } from "./domain/receipt-status";
import { readSettings, type ReceiptSettings } from "./domain/settings";
import type { FollowUp, ReceiptsPageData, TodayData } from "./view-models";
import {
  RECEIPT_ALERT_COLUMNS,
  type ProductStoreStatsRow,
  type ReceiptAlertRow,
  type SettingRow,
  type StoreRow,
  type UserDirectoryRow,
} from "./types";

/** כמה שורות בתוך החלון קוראים לכל היותר. מעבר לזה המסך אומר שהרשימה חלקית. */
const IN_WINDOW_LIMIT = 300;
const STUCK_LIMIT = 30;
/**
 * החלטות שממתינות לביצוע נקראות כולן: זו רשימת עבודה, ושורה שנחתכת ממנה היא החלטה שאף אחד
 * לא יבצע. מספרן חסום במספר שורות הקליטה שבחלון של mart; מעבר לתקרה הזו המסך נכשל בקול.
 */
const FOLLOW_UP_MAX = 5_000;
/** שורות מלאי ומכירות לפי סניף, למוצרים שאפשר להחליט עליהם (עד 330 מוצרים × מספר המחסנים). */
const STORE_STATS_MAX = 50_000;
/** שורות לעמוד ברשימת כל הקליטות. */
export const RECEIPTS_PAGE_LINES = 60;

function fail(what: string, message: string): never {
  throw new Error(`קליטות: ${what} נכשל: ${message}`);
}

async function loadSettings(supabase: SupabaseClient): Promise<SettingRow[]> {
  const { data, error } = await supabase
    .schema("app")
    .from("settings")
    .select("key, value_number, label, unit, min_value, max_value")
    .like("key", "receipts.%")
    .returns<SettingRow[]>();
  if (error) fail("קריאת ההגדרות", error.message);
  return data ?? [];
}

async function loadStores(supabase: SupabaseClient): Promise<StoreInfo[]> {
  const { data, error } = await supabase
    .schema("mart")
    .from("stores")
    .select("id, name, short_name, kind, is_active, display_order")
    .returns<StoreRow[]>();
  if (error) fail("קריאת הסניפים", error.message);
  return (data ?? []).map((store) => ({
    id: store.id,
    name: store.name,
    kind: store.kind,
    isActive: store.is_active,
    displayOrder: store.display_order,
  }));
}

/** מה שהמסך הראשי צריך: מה דורש החלטה, מה ממתין לביצוע, ומה תקוע אחרי שהחלון נסגר. */
export async function getTodayData(): Promise<TodayData> {
  await requireModule("receipts");
  const supabase = await createServerSupabase();
  const alerts = () => supabase.schema("app").from("receipt_alerts");

  const [settingRows, stores, inWindow, stuckRes, pendingLines, users, anyLine] = await Promise.all([
    loadSettings(supabase),
    loadStores(supabase),
    // בתוך החלון, מעל הסף, נשאר מלאי ואין החלטה. מי מהן כבר בימי ההתראה: נקבע ב-domain.
    alerts()
      .select(RECEIPT_ALERT_COLUMNS)
      .eq("above_cost_threshold", true)
      .gt("qty_remaining", 0)
      .is("decision_id", null)
      .gte("days_left", 0)
      .order("days_left", { ascending: true })
      .order("remaining_value", { ascending: false })
      .limit(IN_WINDOW_LIMIT)
      .returns<ReceiptAlertRow[]>(),
    alerts()
      .select(RECEIPT_ALERT_COLUMNS, { count: "exact" })
      .eq("above_cost_threshold", true)
      .gt("qty_remaining", 0)
      .is("decision_id", null)
      .lt("days_left", 0)
      .order("remaining_value", { ascending: false })
      .limit(STUCK_LIMIT)
      .returns<ReceiptAlertRow[]>(),
    readAll<ReceiptAlertRow>(
      "ההחלטות שממתינות",
      (from, to) =>
        alerts()
          .select(RECEIPT_ALERT_COLUMNS, { count: "exact" })
          .eq("decision_execution", "pending")
          .order("decision_at", { ascending: true })
          .order("receipt_line_id", { ascending: true })
          .range(from, to),
      { maxRows: FOLLOW_UP_MAX },
    ),
    supabase.schema("app").from("user_directory").select("user_id, display_name").returns<UserDirectoryRow[]>(),
    alerts().select("receipt_line_id, as_of_date").limit(1).returns<Array<{ receipt_line_id: number; as_of_date: string }>>(),
  ]);

  if (inWindow.error) fail("קריאת השורות שבתוך החלון", inWindow.error.message);
  if (stuckRes.error) fail("קריאת השורות שהחלון שלהן נסגר", stuckRes.error.message);
  if (users.error) fail("קריאת שמות המשתמשים", users.error.message);
  if (anyLine.error) fail("קריאת הקליטות", anyLine.error.message);

  const settings = readSettings(settingRows);
  const toLine = (row: ReceiptAlertRow) => toReceiptLine(row, settings);

  const inWindowLines = (inWindow.data ?? []).map(toLine);
  const needsDecision = sortByUrgency(inWindowLines.filter((line) => line.status === "needs_decision"));
  const watching = sortByUrgency(inWindowLines.filter((line) => line.status === "watching"));
  const stuck = sortStuck((stuckRes.data ?? []).map(toLine).filter((line) => line.status === "window_closed"));
  const stuckTruncated = (stuckRes.count ?? 0) > STUCK_LIMIT;

  const storeName = new Map(stores.map((store) => [store.id, store.name]));
  const userName = new Map((users.data ?? []).map((user) => [user.user_id, user.display_name]));

  const followUps: FollowUp[] = pendingLines.map(toLine).flatMap((line) => {
    if (!line.decision) return [];
    // פרטי ההחלטה מגיעים מה-view עצמו (הגירה 0019), בלי קריאה נוספת לטבלת ההחלטות.
    const { targetStoreId } = line.decision;
    return [
      {
        decisionId: line.decision.id,
        line,
        action: line.decision.action,
        targetStoreName: targetStoreId !== null ? (storeName.get(targetStoreId) ?? null) : null,
        discountPct: line.decision.discountPct,
        note: line.decision.note,
        decidedByName: line.decision.by ? (userName.get(line.decision.by) ?? null) : null,
        decidedAt: line.decision.at,
      },
    ];
  });

  // שלב שני, תלוי בראשון: מכירות לפי סניף רק למוצרים שאפשר להחליט עליהם עכשיו.
  const actionable = [...needsDecision, ...stuck];
  const productIds = [...new Set(actionable.map((line) => line.productId))];
  let sales: StoreSales[] = [];
  if (productIds.length > 0) {
    // שורה לכל מוצר ומחסן: עשרות מוצרים כבר עוברים 1,000 שורות. שורה שנחתכת היא סניף
    // שנעלם מרשימת היעדים להעברה, ולכן קוראים בקבוצות ועד הסוף.
    const rows = await readAllByIds<ProductStoreStatsRow, number>(
      "המכירות לפי סניף",
      productIds,
      (part, from, to) =>
        supabase
          .schema("mart")
          .from("product_store_stats")
          .select("product_id, store_id, stock_qty, sold_30d, sold_90d", { count: "exact" })
          .in("product_id", part)
          .order("product_id")
          .order("store_id")
          .range(from, to),
      { maxRows: STORE_STATS_MAX },
    );
    sales = rows.map((row) => ({
      productId: row.product_id,
      storeId: row.store_id,
      sold30d: Number(row.sold_30d),
      sold90d: Number(row.sold_90d),
      stockQty: Number(row.stock_qty),
    }));
  }
  const transferTargets: Record<number, TransferTarget[]> = {};
  for (const line of actionable) {
    transferTargets[line.lineId] = rankTransferTargets(line.productId, line.storeId, stores, sales);
  }

  return {
    settings,
    needsDecision,
    watchingCount: watching.length,
    nextWatching: watching[0] ?? null,
    inWindowTruncated: (inWindow.data?.length ?? 0) >= IN_WINDOW_LIMIT,
    stuck,
    stuckCount: stuckTruncated ? (stuckRes.count ?? stuck.length) : stuck.length,
    followUps,
    transferTargets,
    salesThrough: anyLine.data?.[0]?.as_of_date ?? null,
    hasAnyReceipts: (anyLine.data?.length ?? 0) > 0,
  };
}

/**
 * עמוד ברשימת כל הקליטות: תעודות שיש בהן שורה מעל סף העלות, מהחדשה לישנה.
 * הדפדוף הוא על שורות (אין view ברמת התעודה); domain/receipt-groups.ts דואג שתעודה לא תיחתך.
 */
export async function getReceiptsPage(offset: number): Promise<ReceiptsPageData> {
  await requireModule("receipts");
  const supabase = await createServerSupabase();
  const from = Number.isInteger(offset) && offset > 0 ? offset : 0;

  const [settingRows, lines] = await Promise.all([
    loadSettings(supabase),
    supabase
      .schema("app")
      .from("receipt_alerts")
      .select(RECEIPT_ALERT_COLUMNS)
      .eq("above_cost_threshold", true)
      .order("received_on", { ascending: false })
      .order("receipt_id", { ascending: false })
      .order("receipt_line_id", { ascending: true })
      .range(from, from + RECEIPTS_PAGE_LINES - 1)
      .returns<ReceiptAlertRow[]>(),
  ]);
  if (lines.error) fail("קריאת רשימת הקליטות", lines.error.message);

  const settings = readSettings(settingRows);
  const page = takeWholeReceipts(
    (lines.data ?? []).map((row) => toReceiptLine(row, settings)),
    from,
    RECEIPTS_PAGE_LINES,
  );
  return { settings, groups: page.groups, offset: from, nextOffset: page.nextOffset };
}

/** ההגדרות של המודול, למסך ההגדרות. */
export async function getReceiptSettings(): Promise<{ settings: ReceiptSettings; canEdit: boolean }> {
  const user = await requireModule("receipts");
  const supabase = await createServerSupabase();
  const rows = await loadSettings(supabase);
  // כתיבה ל-app.settings מותרת לבעלים בלבד (מדיניות settings_update).
  return { settings: readSettings(rows), canEdit: user.role === "owner" };
}
