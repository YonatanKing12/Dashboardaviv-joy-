import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { BackLink, Page } from "@/ui";
import { recordSaleForEmployee } from "@/modules/cellcom/actions";
import { EmployeeSaleScreen } from "@/modules/cellcom/components/employee-sale-screen";
import { getEmployeeSaleScreen } from "@/modules/cellcom/queries";

export const metadata: Metadata = { title: "מכירה בשביל עובד" };

/**
 * מנהל (בסניף שלו) או בעלים (בכל סניף) רושם מכירת סלקום בשביל עובד, גם בתאריך ישן.
 * הפעולה נפרדת מזו של הסוכן; סוכן אינו מגיע למסך הזה.
 */
export default async function CellcomNewSalePage() {
  await requireRole("owner", "manager");
  const screen = await getEmployeeSaleScreen();

  return (
    <Page>
      <BackLink href="/cellcom">מכירות סלקום</BackLink>
      <EmployeeSaleScreen {...screen} submit={recordSaleForEmployee} />
    </Page>
  );
}
