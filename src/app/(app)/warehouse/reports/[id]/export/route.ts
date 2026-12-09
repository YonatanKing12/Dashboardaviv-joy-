/** דוח העברות שמור כקובץ אקסל, עם סימון של מה שבוצע ועם הסינון של המסך. */
import { requireModule } from "@/lib/auth";
import { writeXlsx, xlsxResponse } from "@/lib/excel";
import { idParam, type RawParams } from "@/modules/warehouse/components/params";
import { transfersExportTable } from "@/modules/warehouse/export";
import { getReport } from "@/modules/warehouse/queries";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireModule("warehouse");
  const reportId = idParam({ id: (await params).id }, "id");
  const found = reportId === null ? null : await getReport(reportId);
  if (!found?.report) {
    return new Response("הדוח לא נמצא.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
  const query: RawParams = Object.fromEntries(new URL(request.url).searchParams);
  const table = transfersExportTable({
    lines: found.report.lines,
    stores: found.base.stores,
    filters: { storeId: user.role === "manager" ? null : idParam(query, "store"), departmentId: idParam(query, "dept") },
    stockDate: found.report.summary.stockDate,
    report: found.report.summary,
  });
  return xlsxResponse(await writeXlsx(table), `transfers-report-${found.report.summary.id}.xlsx`);
}
