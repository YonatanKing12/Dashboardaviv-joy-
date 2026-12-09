import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { removeMinMax, saveMinMax } from "@/modules/warehouse/actions";
import { MinMaxScreen } from "@/modules/warehouse/components/minmax-screen";
import { idParam, pageParam, textParam, type RawParams } from "@/modules/warehouse/components/params";
import { WarehouseNav } from "@/modules/warehouse/components/warehouse-nav";
import { getMinMaxData } from "@/modules/warehouse/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "מינימום ומקסימום" };

const BASE = "/warehouse";

export default async function WarehouseMinMaxPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  await requireModule("warehouse");
  const params = await searchParams;
  const data = await getMinMaxData({
    query: textParam(params, "q"),
    productId: idParam(params, "product"),
    page: pageParam(params),
  });

  return (
    <Page>
      <WarehouseNav basePath={BASE} active="minmax" />
      <MinMaxScreen basePath={BASE} data={data} actions={{ save: saveMinMax, remove: removeMinMax }} />
    </Page>
  );
}
