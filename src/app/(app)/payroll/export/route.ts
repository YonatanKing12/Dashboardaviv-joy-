/**
 * הקובץ לרואה החשבון. אותן שורות שמסך השכר מציג (getExportRows קורא לאותו חישוב,
 * או לאותן תוצאות קפואות), כ-CSV או כאקסל (‎?format=xlsx). שני הפורמטים נבנים
 * מאותן שורות; ההבדל הוא רק באריזה.
 */
import { requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { writeXlsx, xlsxResponse } from "@/lib/excel";
import { createServerSupabase } from "@/lib/supabase/server";
import { buildAccountantCsv } from "@/modules/payroll/domain/export";
import { monthLabel } from "@/modules/payroll/domain/rules";
import { accountantXlsxTable } from "@/modules/payroll/export-xlsx";
import { getExportRows } from "@/modules/payroll/queries";

export async function GET(request: Request) {
  await requireRole("owner");
  const query = new URL(request.url).searchParams;
  const periodId = Number(query.get("period"));
  const asXlsx = query.get("format") === "xlsx";
  const data = await getExportRows(Number.isInteger(periodId) && periodId > 0 ? periodId : null);
  if (!data) {
    return new Response("אין תקופה עם כללי בונוס לייצא.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  const status = data.period.status === "closed" ? "סופי, התקופה נסגרה" : "זמני, התקופה עוד פתוחה";
  const title = `שכר ${monthLabel(data.period.month)} (${status})`;
  const fileBase = `payroll-${data.period.month.slice(0, 7)}`;

  await writeAudit(await createServerSupabase(), {
    action: "payroll.export",
    entity: "app.payroll_periods",
    entityId: String(data.period.id),
    summary: `הופק קובץ שכר לרואה החשבון עבור ${monthLabel(data.period.month)}`,
    meta: { rows: data.rows.length, final: data.period.status === "closed", format: asXlsx ? "xlsx" : "csv" },
  });

  if (asXlsx) return xlsxResponse(await writeXlsx(accountantXlsxTable(title, data.rows)), `${fileBase}.xlsx`);

  return new Response(buildAccountantCsv(title, data.rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileBase}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
