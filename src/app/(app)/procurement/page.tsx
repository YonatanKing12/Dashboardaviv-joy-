import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { ProcurementIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "רכש" };

/** שלד. התוכן נבנה ב-src/modules/procurement ומורכב כאן. */
export default async function ProcurementPage() {
  await requireModule("procurement");

  return (
    <Page>
      <EmptyState icon={<ProcurementIcon />} title="עדיין אין הצעות הזמנה">
        <p>כאן יופיעו הצעת ההזמנה מכל ספק, העודפים והמלאי שלא זז.</p>
        <p>ההצעות נשענות על מכירות ומלאי, והן יופיעו אחרי שהנתונים מקומקס ייטענו בפעם הראשונה.</p>
      </EmptyState>
    </Page>
  );
}
