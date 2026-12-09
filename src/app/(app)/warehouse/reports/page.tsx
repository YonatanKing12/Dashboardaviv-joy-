import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { HistoryScreen } from "@/modules/warehouse/components/history-screen";
import { pageParam, type RawParams } from "@/modules/warehouse/components/params";
import { WarehouseNav } from "@/modules/warehouse/components/warehouse-nav";
import { getReportHistory } from "@/modules/warehouse/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "דוחות העברה" };

const BASE = "/warehouse";

export default async function WarehouseReportsPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  await requireModule("warehouse");
  const data = await getReportHistory(pageParam(await searchParams));

  return (
    <Page>
      <WarehouseNav basePath={BASE} active="reports" />
      <HistoryScreen
        basePath={BASE}
        reports={data.reports}
        page={data.page}
        pageCount={data.pageCount}
        canEdit={data.base.canEdit}
      />
    </Page>
  );
}
