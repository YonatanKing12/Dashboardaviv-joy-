import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { getDataFreshness } from "@/lib/data-freshness";
import { deleteReport, saveReport, setLineDone } from "@/modules/warehouse/actions";
import { idParam, pageParam, type RawParams } from "@/modules/warehouse/components/params";
import { TransfersScreen } from "@/modules/warehouse/components/transfers-screen";
import { WarehouseNav } from "@/modules/warehouse/components/warehouse-nav";
import { buildTransferView } from "@/modules/warehouse/domain/view";
import { getTodayData } from "@/modules/warehouse/queries";
import { EmptyState, Page } from "@/ui";
import { WarehouseIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "מחסנים" };

const BASE = "/warehouse";

/** מה להעביר היום: החישוב מהמלאי העדכני, או הדוח שכבר נשמר עליו. */
export default async function WarehousePage({ searchParams }: { searchParams: Promise<RawParams> }) {
  await requireModule("warehouse");
  const params = await searchParams;
  const departmentId = idParam(params, "dept");
  const fresh = params.fresh === "1";
  // אותה שורה שהמעטפת כבר קראה בבקשה הזאת (cache), לא קריאה נוספת למסד.
  const [data, freshness] = await Promise.all([getTodayData({ departmentId, fresh }), getDataFreshness()]);
  const { base } = data;

  const isManager = data.mode === "manager";
  const report = data.mode === "live" ? null : data.report;
  const lines = data.mode === "live" ? data.live.lines : (report?.lines ?? []);
  // מנהל סניף מקבל מהמסד רק את השורות של הסניף שלו, ולכן אין לו בורר סניף.
  const storeId = isManager ? null : idParam(params, "store");

  return (
    <Page>
      <WarehouseNav basePath={BASE} active="today" />
      {isManager && !report ? (
        <EmptyState icon={<WarehouseIcon />} title="עוד אין רשימת העברות לסניף שלך">
          <p>הרכש שומר רשימת העברות אחרי שהמלאי מתעדכן. כשתישמר רשימה שיש בה העברות אל הסניף שלך או ממנו, היא תופיע כאן.</p>
        </EmptyState>
      ) : (
        <TransfersScreen
          basePath={BASE}
          path={BASE}
          mode={data.mode === "live" ? "live" : "saved"}
          isToday
          fresh={fresh}
          canEdit={base.canEdit}
          stockDate={base.stockDate}
          report={report?.summary ?? null}
          view={buildTransferView(lines, base.stores, { storeId, departmentId }, pageParam(params))}
          totalBeforeFilter={lines.length}
          stores={base.stores}
          departments={base.departments}
          storeId={storeId}
          departmentId={departmentId}
          lockedStore={isManager}
          shortageCount={data.mode === "live" ? data.live.shortageCount : null}
          hasDefaults={base.defaults.length > 0}
          hasCentral={base.stores.some((s) => s.role === "central")}
          unclassifiedStores={freshness.unclassifiedStores}
          canClassify={base.user.role === "owner"}
          actions={{ save: saveReport, setDone: setLineDone, remove: deleteReport }}
        />
      )}
    </Page>
  );
}
