import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { WarehouseIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "מחסנים" };

/** שלד. התוכן נבנה ב-src/modules/warehouse ומורכב כאן. */
export default async function WarehousePage() {
  await requireModule("warehouse");

  return (
    <Page>
      <EmptyState icon={<WarehouseIcon />} title="עדיין אין המלצות העברה">
        <p>כאן יופיע מה כדאי להעביר בין הסניפים, לפי המינימום והמקסימום של כל מוצר.</p>
        <p>ההמלצות מחושבות ממלאי הסניפים, והן יופיעו אחרי שקובץ המלאי היומי מקומקס ייטען בפעם הראשונה.</p>
      </EmptyState>
    </Page>
  );
}
