import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { EmptyState, Page, Section } from "@/ui";
import { PayrollIcon } from "@/ui/icons";
import { PeriodLine } from "@/modules/payroll/components/owner-screen";
import { OWNER_NAV, PayrollNav } from "@/modules/payroll/components/payroll-nav";
import { ActivatePeriodButton, NewPeriodForm, PeriodPicker } from "@/modules/payroll/components/period-controls";
import { RatesForm, RulesEditor } from "@/modules/payroll/components/rules-editor";
import { nextMonth } from "@/modules/payroll/domain/rules";
import { getRulesScreen } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "כללי בונוס" };

function currentMonth(): string {
  return `${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date()).slice(0, 7)}-01`;
}

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  await requireRole("owner");
  const { period: periodText } = await searchParams;
  const periodId = Number(periodText);
  const screen = await getRulesScreen(Number.isInteger(periodId) && periodId > 0 ? periodId : null);
  const { period } = screen;
  const latest = screen.periods[0];
  const newPeriod = <NewPeriodForm suggestedMonth={latest ? nextMonth(latest.month) : currentMonth()} canCopy={screen.periods.length > 0} />;

  if (!period) {
    return (
      <Page>
        <PayrollNav items={OWNER_NAV} current="/payroll/rules" />
        <EmptyState icon={<PayrollIcon />} title="עוד לא נפתחה תקופת שכר" action={newPeriod}>
          <p>כללי הבונוס, התעריפים והתקרות שייכים תמיד לתקופה חודשית. פתחו תקופה ראשונה והגדירו אותם.</p>
        </EmptyState>
      </Page>
    );
  }

  const locked = period.status === "closed";
  return (
    <Page>
      <PayrollNav items={OWNER_NAV} current="/payroll/rules" />
      <div className="flex flex-col gap-4">
        <PeriodLine period={period} />
        {locked ? <p className="max-w-prose text-ink-muted">התקופה נסגרה. הכללים מוצגים כמו שהיו, ואי אפשר לשנות אותם.</p> : null}
        <div className="flex flex-wrap items-start gap-2">
          {period.status === "draft" ? <ActivatePeriodButton period={period} /> : null}
          {newPeriod}
          <PeriodPicker periods={screen.periods} currentId={period.id} basePath="/payroll/rules" />
        </div>
      </div>

      <Section title="סוכנים">
        <RatesForm key={`agent-${period.id}`} periodId={period.id} payScope="agent" rates={screen.rates.agent} locked={locked} />
        <RulesEditor periodId={period.id} payScope="agent" rules={screen.rules} categories={screen.categories} stores={screen.stores} locked={locked} />
      </Section>

      <Section title="מנהלים">
        <RatesForm key={`manager-${period.id}`} periodId={period.id} payScope="manager" rates={screen.rates.manager} locked={locked} />
        <RulesEditor periodId={period.id} payScope="manager" rules={screen.rules} categories={screen.categories} stores={screen.stores} locked={locked} />
      </Section>
    </Page>
  );
}
