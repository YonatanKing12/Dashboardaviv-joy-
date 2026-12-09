import { WarehouseSkeleton } from "@/modules/warehouse/components/warehouse-skeleton";
import { Page } from "@/ui";

export default function Loading() {
  return (
    <Page>
      <WarehouseSkeleton />
    </Page>
  );
}
