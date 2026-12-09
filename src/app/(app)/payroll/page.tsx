import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { PayrollIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "שכר" };

/** שלד. התוכן נבנה ב-src/modules/payroll ומורכב כאן. */
export default async function PayrollPage() {
  await requireModule("payroll");

  return (
    <Page>
      <EmptyState icon={<PayrollIcon />} title="עדיין אין יעדים ושכר">
        <p>כאן יופיעו היעדים, הבונוסים וחישוב השכר של העובדים.</p>
        <p>קודם מגדירים עובדים וכללי בונוס במסך ההגדרות; החישוב עצמו נשען על נתוני המכירות.</p>
      </EmptyState>
    </Page>
  );
}
