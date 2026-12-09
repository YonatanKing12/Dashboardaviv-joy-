import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { ButtonLink, Page } from "@/ui";
import { DailyTargets } from "@/modules/payroll/components/daily-targets";
import { MANAGER_NAV, OWNER_NAV, PayrollNav } from "@/modules/payroll/components/payroll-nav";
import { getTargetsScreen } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "יעדים יומיים" };

export default async function TargetsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireModule("payroll");
  const { page: pageText } = await searchParams;
  const page = Math.max(0, Math.trunc(Number(pageText)) || 0);
  const screen = await getTargetsScreen(page);

  return (
    <Page>
      <PayrollNav items={user.role === "owner" ? OWNER_NAV : MANAGER_NAV} current="/payroll/targets" />
      <DailyTargets screen={screen} />
      {page > 0 || screen.hasMore ? (
        <nav aria-label="דפים" className="flex gap-2">
          {page > 0 ? (
            <ButtonLink href={`/payroll/targets?page=${page - 1}`} size="sm">
              חדשים יותר
            </ButtonLink>
          ) : null}
          {screen.hasMore ? (
            <ButtonLink href={`/payroll/targets?page=${page + 1}`} size="sm">
              ישנים יותר
            </ButtonLink>
          ) : null}
        </nav>
      ) : null}
    </Page>
  );
}
