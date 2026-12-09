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
 */
import "server-only";

import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";

export type DataFreshness = { asOf: Date | null };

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
      .select("sales_through")
      .maybeSingle<{ sales_through: string | null }>();
    if (error || !data) return { asOf: null };
    return { asOf: dayToDate(data.sales_through) };
  } catch {
    return { asOf: null };
  }
});
