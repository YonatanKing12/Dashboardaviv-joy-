import Link from "next/link";
import type { ReactNode } from "react";
import type { Role } from "@/lib/auth/roles";
import { cx } from "@/lib/cx";
import { Page, Section } from "@/ui";
import { DailyTargets } from "@/modules/payroll/components/daily-targets";
import { ManagerView } from "@/modules/payroll/components/manager-view";
import { MetricsUpload } from "@/modules/payroll/components/metrics-upload";
import { EmployeeDetail, OwnerPayroll } from "@/modules/payroll/components/owner-pages";
import { PeriodLine } from "@/modules/payroll/components/owner-screen";
import { PayrollNav, type PayrollNavItem } from "@/modules/payroll/components/payroll-nav";
import { ActivatePeriodButton, NewPeriodForm, PeriodPicker } from "@/modules/payroll/components/period-controls";
import { PortalView } from "@/modules/payroll/components/portal-view";
import { RatesForm, RulesEditor } from "@/modules/payroll/components/rules-editor";
import {
  closedScreen,
  FIXTURE_PERIOD,
  fixtureEmployee,
  managerScreen,
  noRulesScreen,
  ownerScreen,
  portalClosedScreen,
  portalNewEmployeeScreen,
  portalScreen,
  rulesScreen,
  targetsScreen,
  UPLOAD_SAMPLE,
  uploadScreen,
} from "@/modules/payroll/fixtures";
import type { PayrollScreen } from "@/modules/payroll/types";
import { AppShell } from "../../../_shell/app-shell";

async function noop() {
  "use server";
}

const BASE = "/dev/preview/payroll";

/** כל המצבים שאפשר לראות, לפי תפקיד. ‎/dev/preview/payroll?view=portal */
const VIEWS: Array<{ id: string; label: string; role: Role }> = [
  { id: "owner", label: "בעלים: שכר", role: "owner" },
  { id: "employee", label: "בעלים: עובד", role: "owner" },
  { id: "capped", label: "בעלים: עובד בתקרה", role: "owner" },
  { id: "failed", label: "בעלים: לא חושב", role: "owner" },
  { id: "closed", label: "בעלים: תקופה סגורה", role: "owner" },
  { id: "norules", label: "בעלים: בלי כללים", role: "owner" },
  { id: "rules", label: "בעלים: כללים", role: "owner" },
  { id: "targets", label: "בעלים: יעדים", role: "owner" },
  { id: "upload", label: "בעלים: העלאה", role: "owner" },
  { id: "manager", label: "מנהל: הסניף", role: "manager" },
  { id: "manager-targets", label: "מנהל: יעדים", role: "manager" },
  { id: "targets-empty", label: "מנהל: בלי יעדים", role: "manager" },
  { id: "portal", label: "סוכן: האזור שלי", role: "agent" },
  { id: "portal-new", label: "סוכן: עובד חדש", role: "agent" },
  { id: "portal-closed", label: "סוכן: חודש סגור", role: "agent" },
];

const OWNER_NAV: PayrollNavItem[] = [
  { href: `${BASE}?view=owner`, label: "שכר" },
  { href: `${BASE}?view=targets`, label: "יעדים יומיים" },
  { href: `${BASE}?view=rules`, label: "כללי בונוס" },
  { href: `${BASE}?view=upload`, label: "העלאת נתונים" },
];
const MANAGER_NAV: PayrollNavItem[] = [
  { href: `${BASE}?view=manager`, label: "הסניף שלי" },
  { href: `${BASE}?view=manager-targets`, label: "יעדים יומיים" },
];

function Owner({ screen }: { screen: PayrollScreen }) {
  return <OwnerPayroll screen={screen} basePath={BASE} exportHref={`${BASE}?view=owner`} rulesHref={`${BASE}?view=rules`} />;
}

function OwnerEmployee({ employeeId }: { employeeId: number }) {
  const data = fixtureEmployee(employeeId);
  if (!data) return null;
  return <EmployeeDetail row={data.row} period={FIXTURE_PERIOD} adjustments={data.adjustments} backHref={`${BASE}?view=owner`} />;
}

function body(view: string): ReactNode {
  switch (view) {
    case "employee":
      return <OwnerEmployee employeeId={102} />;
    case "capped":
      return <OwnerEmployee employeeId={103} />;
    case "failed":
      return <OwnerEmployee employeeId={203} />;
    case "closed":
      return (
        <>
          <PayrollNav items={OWNER_NAV} current={`${BASE}?view=owner`} />
          <Owner screen={closedScreen} />
        </>
      );
    case "norules":
      return (
        <>
          <PayrollNav items={OWNER_NAV} current={`${BASE}?view=owner`} />
          <Owner screen={noRulesScreen} />
        </>
      );
    case "rules":
      return (
        <>
          <PayrollNav items={OWNER_NAV} current={`${BASE}?view=rules`} />
          <div className="flex flex-col gap-4">
            <PeriodLine period={FIXTURE_PERIOD} />
            <div className="flex flex-wrap items-start gap-2">
              <NewPeriodForm suggestedMonth="2027-02-01" canCopy />
              <PeriodPicker periods={rulesScreen.periods} currentId={FIXTURE_PERIOD.id} basePath={BASE} />
            </div>
          </div>
          <Section title="סוכנים">
            <RatesForm periodId={FIXTURE_PERIOD.id} payScope="agent" rates={rulesScreen.rates.agent} locked={false} />
            <RulesEditor periodId={FIXTURE_PERIOD.id} payScope="agent" rules={rulesScreen.rules} categories={rulesScreen.categories} stores={rulesScreen.stores} locked={false} />
          </Section>
          <Section title="מנהלים">
            <RatesForm periodId={FIXTURE_PERIOD.id} payScope="manager" rates={rulesScreen.rates.manager} locked={false} />
            <RulesEditor periodId={FIXTURE_PERIOD.id} payScope="manager" rules={rulesScreen.rules} categories={rulesScreen.categories} stores={rulesScreen.stores} locked={false} />
          </Section>
        </>
      );
    case "draft":
      return <ActivatePeriodButton period={{ ...FIXTURE_PERIOD, status: "draft" }} />;
    case "targets":
      return (
        <>
          <PayrollNav items={OWNER_NAV} current={`${BASE}?view=targets`} />
          <DailyTargets screen={targetsScreen("owner")} />
        </>
      );
    case "upload":
      return (
        <>
          <PayrollNav items={OWNER_NAV} current={`${BASE}?view=upload`} />
          <PeriodLine period={FIXTURE_PERIOD} />
          <MetricsUpload screen={uploadScreen} initialText={UPLOAD_SAMPLE} />
        </>
      );
    case "manager":
      return (
        <>
          <PayrollNav items={MANAGER_NAV} current={`${BASE}?view=manager`} />
          <ManagerView screen={managerScreen} />
        </>
      );
    case "manager-targets":
      return (
        <>
          <PayrollNav items={MANAGER_NAV} current={`${BASE}?view=manager-targets`} />
          <DailyTargets screen={targetsScreen("manager")} />
        </>
      );
    case "targets-empty":
      return (
        <>
          <PayrollNav items={MANAGER_NAV} current={`${BASE}?view=manager-targets`} />
          <DailyTargets screen={targetsScreen("manager", true)} />
        </>
      );
    case "portal":
      return <PortalView {...portalScreen} cellcomHref={`${BASE}?view=portal`} />;
    case "portal-new":
      return <PortalView {...portalNewEmployeeScreen} cellcomHref={`${BASE}?view=portal`} />;
    case "portal-closed":
      return <PortalView {...portalClosedScreen} cellcomHref={`${BASE}?view=portal`} />;
    default:
      return (
        <>
          <PayrollNav items={OWNER_NAV} current={`${BASE}?view=owner`} />
          <Owner screen={ownerScreen} />
        </>
      );
  }
}

/** תצוגה מקדימה של מודול השכר והפורטל, עם נתוני דוגמה ובלי מסד. רק בהרצת פיתוח. */
export default async function PayrollPreviewPage({ searchParams }: { searchParams: Promise<{ view?: string; bare?: string }> }) {
  const params = await searchParams;
  const current = VIEWS.find((v) => v.id === params.view) ?? VIEWS[0]!;

  return (
    <AppShell
      user={{ name: "משתמש לדוגמה", email: "user@example.com", role: current.role }}
      dataAsOf={new Date("2026-12-12T06:30:00Z")}
      signOutAction={noop}
      pathOverride={current.role === "agent" ? "/portal" : "/payroll"}
    >
      <Page>
        {params.bare === "1" ? null : (
          <nav aria-label="מצב לתצוגה" className="flex flex-wrap gap-1.5">
            {VIEWS.map((v) => (
              <Link
                key={v.id}
                href={`${BASE}?view=${v.id}`}
                className={cx(
                  "inline-flex min-h-9 items-center rounded-full px-3 text-xs font-medium",
                  v.id === current.id ? "bg-ink text-bg" : "bg-sunken text-ink-muted",
                )}
              >
                {v.label}
              </Link>
            ))}
          </nav>
        )}
        {body(current.id)}
      </Page>
    </AppShell>
  );
}
