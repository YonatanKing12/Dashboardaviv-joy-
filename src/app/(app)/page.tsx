import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { canAccess, homePathFor, requireModule, requireUser } from "@/lib/auth";
import { EmptyState, Page } from "@/ui";
import { CompassIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "מצפן" };

/** שלד. התוכן נבנה ב-src/modules/dashboard ומורכב כאן. */
export default async function DashboardPage() {
  // מסך הבית. מי שהתפקיד שלו לא כולל את המצפן (רכש, סוכן) עובר למסך הבית שלו.
  const user = await requireUser();
  if (!canAccess(user.role, "dashboard")) redirect(homePathFor(user.role));
  await requireModule("dashboard");

  return (
    <Page>
      <EmptyState icon={<CompassIcon />} title="תמונת המצב עוד לא מוכנה">
        <p>כאן תופיע התשובה לשאלה איך החודש הולך: מכירות, רווח וצפי לסוף החודש, לכל הרשת ולכל סניף.</p>
        <p>המסך יתמלא אחרי שנתוני המכירות מקומקס ייטענו למערכת בפעם הראשונה.</p>
      </EmptyState>
    </Page>
  );
}
