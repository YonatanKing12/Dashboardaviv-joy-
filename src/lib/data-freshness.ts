/**
 * "מעודכן עד": היום האחרון שיש לו נתוני מכירות, מתוך mart.data_status.
 *
 * mart.data_status היא שורה אחת שהצינור הלילי מעדכן בסוף כל ריצה (DATA_MODEL 2.3).
 * מוצג sales_through, היום העסקי האחרון שנטען, ולא השעה שבה הצינור רץ: ריצה שהצליחה
 * הלילה מביאה את הנתונים של אתמול, ו"מעודכן עד היום" היה מטעה.
 *
 * הפונקציה רצה ב-layout של כל מסך, ולכן היא לא נכשלת אף פעם: אם אין שורה, אין
 * הרשאה או שהקריאה נפלה, מוחזר null והמעטפת מציגה שעוד אין נתונים. לא מוחזר תאריך מומצא.
 * התוצאה נשמרת לאורך בקשה אחת.
 *
 * מאותה שורה, באותה קריאה, מגיעים גם מצב הריצה האחרונה ומספר המחסנים שעוד לא סווגו.
 * מסכי המלאי (מחסנים, רכש) קוראים לפונקציה הזאת כדי לומר למה המספרים חלקיים; בזכות
 * ה-cache זו אותה קריאה של המעטפת, ולא קריאה נוספת למסד.
 */
import "server-only";

import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";

export type DataFreshness = {
  asOf: Date | null;
  /** מצב הריצה האחרונה של הצינור (success, partial, failed, running), או null כשלא ידוע. */
  lastRunStatus: string | null;
  /** כמה מחסנים הגיעו מקומקס ועוד לא סווגו. המלאי שלהם לא נספר. null כשלא ידוע. */
  unclassifiedStores: number | null;
};

const UNKNOWN: DataFreshness = { asOf: null, lastRunStatus: null, unclassifiedStores: null };

type StatusRow = { sales_through: string | null; last_run_status: string | null; unclassified_stores: number | null };

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** תאריך של המסד (YYYY-MM-DD) כרגע בצהרי אותו יום בישראל, כדי שלא יזוז יום בפורמט. */
function dayToDate(value: unknown): Date | null {
  if (typeof value !== "string" || !DAY.test(value)) return null;
  const date = new Date(`${value}T10:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const getDataFreshness = cache(async (): Promise<DataFreshness> => {
  try {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase
      .schema("mart")
      .from("data_status")
      .select("sales_through, last_run_status, unclassified_stores")
      .maybeSingle<StatusRow>();
    if (error || !data) return UNKNOWN;
    return {
      asOf: dayToDate(data.sales_through),
      lastRunStatus: typeof data.last_run_status === "string" ? data.last_run_status : null,
      unclassifiedStores: typeof data.unclassified_stores === "number" ? data.unclassified_stores : null,
    };
  } catch {
    return UNKNOWN;
  }
});
