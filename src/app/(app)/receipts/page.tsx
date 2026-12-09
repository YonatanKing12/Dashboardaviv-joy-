import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { ReceiptsIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "קליטות" };

/** שלד. התוכן נבנה ב-src/modules/receipts ומורכב כאן. */
export default async function ReceiptsPage() {
  await requireModule("receipts");

  return (
    <Page>
      <EmptyState icon={<ReceiptsIcon />} title="אין קליטות שדורשות החלטה">
        <p>כאן תופיע רשימת מה שדורש החלטה היום: סחורה שנכנסה, עוד לא נמכרה, וחלון ההחזרה שלה עומד להיסגר.</p>
        <p>הרשימה תתחיל להתמלא אחרי שתעודות הכניסה מקומקס ייטענו למערכת.</p>
      </EmptyState>
    </Page>
  );
}
