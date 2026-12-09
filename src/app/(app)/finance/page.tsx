import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { FinanceIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "כספים" };

/** שלד. התוכן נבנה ב-src/modules/finance ומורכב כאן. */
export default async function FinancePage() {
  await requireModule("finance");

  return (
    <Page>
      <EmptyState icon={<FinanceIcon />} title="עדיין אין נתוני כספים">
        <p>כאן יופיעו כרטסות הספקים, השיקים, התאמת הכרטסת והתזרים.</p>
        <p>המסך יתמלא אחרי ייבוא הכרטסות והשיקים מקומקס. שיקים ידניים יוזנו כאן ישירות.</p>
      </EmptyState>
    </Page>
  );
}
