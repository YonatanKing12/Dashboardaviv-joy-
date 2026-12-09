/**
 * הקובץ לרואה החשבון. אותן שורות שמסך השכר מציג (getExportRows קורא לאותו חישוב,
 * או לאותן תוצאות קפואות), בפורמט CSV. הספרייה exceljs לא מותקנת בריפו; כשתותקן,
 * רק הפונקציה שבונה את הקובץ מתחלפת.
 */
import { requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { createServerSupabase } from "@/lib/supabase/server";
import { buildAccountantCsv } from "@/modules/payroll/domain/export";
import { monthLabel } from "@/modules/payroll/domain/rules";
import { getExportRows } from "@/modules/payroll/queries";

export async function GET(request: Request) {
  await requireRole("owner");
  const periodId = Number(new URL(request.url).searchParams.get("period"));
  const data = await getExportRows(Number.isInteger(periodId) && periodId > 0 ? periodId : null);
  if (!data) {
    return new Response("אין תקופה עם כללי בונוס לייצא.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  const status = data.period.status === "closed" ? "סופי, התקופה נסגרה" : "זמני, התקופה עוד פתוחה";
  const csv = buildAccountantCsv(`שכר ${monthLabel(data.period.month)} (${status})`, data.rows);

  await writeAudit(await createServerSupabase(), {
    action: "payroll.export",
    entity: "app.payroll_periods",
    entityId: String(data.period.id),
    summary: `הופק קובץ שכר לרואה החשבון עבור ${monthLabel(data.period.month)}`,
    meta: { rows: data.rows.length, final: data.period.status === "closed" },
  });

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payroll-${data.period.month.slice(0, 7)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
