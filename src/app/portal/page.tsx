import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { PortalIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "האזור שלי" };

/**
 * שלד. הפורטל מרכיב רכיבים מ-src/modules/payroll (יעדים, בונוס, שכר)
 * ומ-src/modules/cellcom (רישום מכירה). הסוכן רואה רק את הנתונים של עצמו; RLS אוכף.
 */
export default async function PortalPage() {
  await requireModule("portal");

  return (
    <Page>
      <EmptyState icon={<PortalIcon />} title="האזור האישי עוד לא מוכן">
        <p>כאן יופיעו היעדים שלך, הבונוס שנצבר החודש והמכירות שרשמת, וכאן תירשם מכירת סלקום חדשה.</p>
        <p>המסך ייפתח כשמנהל המערכת יגדיר יעדים וכללי בונוס.</p>
      </EmptyState>
    </Page>
  );
}
