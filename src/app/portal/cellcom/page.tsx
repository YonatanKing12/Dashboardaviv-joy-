import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { BackLink, Page } from "@/ui";
import { recordSale } from "@/modules/cellcom/actions";
import { AgentSaleScreen } from "@/modules/cellcom/components/agent-sale-screen";
import { getAgentSaleScreen } from "@/modules/cellcom/queries";

export const metadata: Metadata = { title: "מכירת סלקום" };

/**
 * רישום מכירת סלקום לסוכן. הסוכן מזוהה לפי המשתמש המחובר: אין בחירת סוכן ואין קוד משותף.
 * הוא רואה וכותב רק את המכירות של עצמו; המסד אוכף זאת.
 */
export default async function PortalCellcomPage() {
  await requireModule("portal");
  const screen = await getAgentSaleScreen();

  return (
    <Page>
      {/* לסוכן אין ניווט ראשי (יש לו יעד אחד), ולכן זו הדרך חזרה לאזור האישי. */}
      <BackLink href="/portal">האזור שלי</BackLink>
      <AgentSaleScreen {...screen} submit={recordSale} />
    </Page>
  );
}
