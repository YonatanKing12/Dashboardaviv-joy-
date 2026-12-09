import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { CellcomIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "סלקום" };

/** שלד. התוכן נבנה ב-src/modules/cellcom ומורכב כאן. */
export default async function CellcomPage() {
  await requireModule("cellcom");

  return (
    <Page>
      <EmptyState icon={<CellcomIcon />} title="עדיין לא נרשמו מכירות סלקום">
        <p>כאן יירשמו מכירות סלקום ויופיעו העסקאות והמלאי.</p>
        <p>מכירות סלקום לא מגיעות מקומקס: כל מכירה נרשמת כאן, על ידי הסוכן או מנהל הסניף.</p>
      </EmptyState>
    </Page>
  );
}
