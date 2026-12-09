import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { SettingsIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "הגדרות" };

/** שלד. התוכן נבנה ב-src/modules/settings ומורכב כאן. */
export default async function SettingsPage() {
  await requireModule("settings");

  return (
    <Page>
      <EmptyState icon={<SettingsIcon />} title="ההגדרות עוד לא נבנו">
        <p>כאן ינוהלו העובדים, הסניפים, המחסנים, כללי הבונוס והמשתמשים.</p>
        <p>עד שהמסך ייבנה, משתמשים ותפקידים מוגדרים ישירות במסד הנתונים.</p>
      </EmptyState>
    </Page>
  );
}
