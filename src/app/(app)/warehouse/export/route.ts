/**
 * רשימת ההעברות של היום כקובץ אקסל: אותן שורות שהמסך הראשי מציג, עם אותו סינון
 * (סניף, מחלקה, חישוב מחדש), בלי דפדוף.
 */
import { requireModule } from "@/lib/auth";
import { writeXlsx, xlsxResponse } from "@/lib/excel";
import { idParam, type RawParams } from "@/modules/warehouse/components/params";
import { transfersExportTable } from "@/modules/warehouse/export";
import { getTodayData } from "@/modules/warehouse/queries";

export async function GET(request: Request) {
  await requireModule("warehouse");
  const params: RawParams = Object.fromEntries(new URL(request.url).searchParams);
  const departmentId = idParam(params, "dept");
  const data = await getTodayData({ departmentId, fresh: params.fresh === "1" });

  const report = data.mode === "live" ? null : data.report;
  const lines = data.mode === "live" ? data.live.lines : (report?.lines ?? []);
  // מנהל סניף מקבל מהמסד רק את השורות של הסניף שלו, ולכן אין לו סינון לפי סניף.
  const storeId = data.mode === "manager" ? null : idParam(params, "store");

  const table = transfersExportTable({
    lines,
    stores: data.base.stores,
    filters: { storeId, departmentId },
    stockDate: data.base.stockDate,
    report: report?.summary ?? null,
  });
  return xlsxResponse(await writeXlsx(table), `transfers-${report?.summary.stockDate ?? data.base.stockDate ?? "today"}.xlsx`);
}
