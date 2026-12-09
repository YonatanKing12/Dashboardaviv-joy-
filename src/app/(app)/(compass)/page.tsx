import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { canAccess, homePathFor, requireModule, requireUser } from "@/lib/auth";
import { CompassScreen } from "@/modules/dashboard/components/compass-screen";
import { getCompass } from "@/modules/dashboard/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "מצפן" };

type SearchParams = Promise<{ month?: string | string[]; branch?: string | string[] }>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** המצפן: שומר, קריאת נתונים, הרכבה. התוכן ב-src/modules/dashboard. */
export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  // מסך הבית. מי שהתפקיד שלו לא כולל את המצפן (רכש, סוכן) עובר למסך הבית שלו.
  const user = await requireUser();
  if (!canAccess(user.role, "dashboard")) redirect(homePathFor(user.role));
  await requireModule("dashboard");

  const params = await searchParams;
  const result = await getCompass({ month: first(params.month), branch: first(params.branch) });

  return (
    <Page>
      <CompassScreen result={result} />
    </Page>
  );
}
