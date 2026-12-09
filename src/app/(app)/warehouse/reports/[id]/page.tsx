import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { deleteReport, saveReport, setLineDone } from "@/modules/warehouse/actions";
import { idParam, pageParam, type RawParams } from "@/modules/warehouse/components/params";
import { TransfersScreen } from "@/modules/warehouse/components/transfers-screen";
import { WarehouseNav } from "@/modules/warehouse/components/warehouse-nav";
import { buildTransferView } from "@/modules/warehouse/domain/view";
import { getReport } from "@/modules/warehouse/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "דוח העברות" };

const BASE = "/warehouse";

/** דוח שמור: הרשימה כפי שהייתה כשנשמרה, עם סימון של מה שבוצע. */
export default async function WarehouseReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawParams>;
}) {
  const user = await requireModule("warehouse");
  const reportId = idParam({ id: (await params).id }, "id");
  if (reportId === null) notFound();

  const [{ base, report }, query] = await Promise.all([getReport(reportId), searchParams]);
  if (!report) notFound();

  const isManager = user.role === "manager";
  const storeId = isManager ? null : idParam(query, "store");
  const departmentId = idParam(query, "dept");

  return (
    <Page>
      <WarehouseNav basePath={BASE} active="reports" />
      <TransfersScreen
        basePath={BASE}
        path={`${BASE}/reports/${reportId}`}
        mode="saved"
        isToday={false}
        canEdit={base.canEdit}
        stockDate={report.summary.stockDate}
        report={report.summary}
        view={buildTransferView(report.lines, base.stores, { storeId, departmentId }, pageParam(query))}
        totalBeforeFilter={report.lines.length}
        stores={base.stores}
        departments={base.departments}
        storeId={storeId}
        departmentId={departmentId}
        lockedStore={isManager}
        shortageCount={null}
        hasDefaults
        hasCentral
        actions={{ save: saveReport, setDone: setLineDone, remove: deleteReport }}
      />
    </Page>
  );
}
