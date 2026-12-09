import { Page } from "@/ui";
import { OwedScreen } from "@/modules/cellcom/components/owed-screen";
import { SalesScreen } from "@/modules/cellcom/components/sales-screen";
import { SectionNav, type CellcomView } from "@/modules/cellcom/components/section-nav";
import { SettingsScreen } from "@/modules/cellcom/components/settings-screen";
import { StockScreen } from "@/modules/cellcom/components/stock-screen";
import { monthLabel, recentMonths } from "@/modules/cellcom/domain/commission";
import {
  FIXTURE_MONTH,
  FIXTURE_TODAY,
  fixtureAliases,
  fixtureBranches,
  fixtureEmployees,
  fixtureModels,
  fixtureOwed,
  fixtureRates,
  fixtureSales,
  fixtureStock,
  fixtureSummary,
  fixtureSuppliers,
} from "@/modules/cellcom/fixtures";
import { PreviewShell, type PreviewLink } from "./preview-shell";

const BASE = "/dev/preview/cellcom";
const VIEWS: CellcomView[] = ["sales", "stock", "owed", "settings"];

/**
 * תצוגה מקדימה של מסכי סלקום עם נתוני דוגמה, בלי מסד ובלי כניסה.
 * ‎?view=sales|stock|owed|settings  ‎&role=owner|manager  ‎&state=empty|norate
 */
export default async function CellcomPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; role?: string; state?: string; month?: string; store?: string; agent?: string }>;
}) {
  const params = await searchParams;
  const role = params.role === "manager" ? "manager" : "owner";
  const isOwner = role === "owner";
  const state = params.state === "empty" || params.state === "norate" ? params.state : "full";
  const allowed: CellcomView[] = isOwner ? VIEWS : ["sales", "stock"];
  const view = allowed.find((v) => v === params.view) ?? "sales";

  const href = (v: CellcomView, extra: Record<string, string> = {}) =>
    `${BASE}?${new URLSearchParams({ view: v, role, ...(state !== "full" ? { state } : {}), ...extra }).toString()}`;
  const hrefs = Object.fromEntries(allowed.map((v) => [v, href(v)]));

  const links: PreviewLink[] = [
    { label: "בעלים", href: `${BASE}?view=${view}`, active: isOwner && state === "full" },
    { label: "מנהל סניף", href: `${BASE}?view=sales&role=manager`, active: !isOwner && state === "full" },
    { label: "ריק", href: `${BASE}?view=${view}&role=${role}&state=empty`, active: state === "empty" },
    { label: "בלי תעריף עמלה", href: `${BASE}?view=${view}&state=norate`, active: state === "norate" },
    { label: "מכירה בשביל עובד", href: `${BASE}/new?role=${role}`, active: false },
    { label: "הטופס של הסוכן", href: `${BASE}/portal`, active: false },
  ];

  const empty = state === "empty";
  const rates = state === "norate" ? [] : fixtureRates;
  const managerStore = 1;
  const storeId = isOwner ? (Number(params.store) || null) : null;
  const employeeId = Number(params.agent) || null;
  const visibleSales = (empty ? [] : fixtureSales).filter(
    (s) =>
      (isOwner || s.store_id === managerStore) &&
      (storeId === null || s.store_id === storeId) &&
      (employeeId === null || s.employee_id === employeeId),
  );

  return (
    <PreviewShell role={role} path="/cellcom" links={links}>
      <Page>
        <SectionNav current={view} hrefs={hrefs} />
        {view === "sales" ? (
          <SalesScreen
            summary={fixtureSummary({ rates: isOwner ? rates : null, storeId: isOwner ? storeId : managerStore, empty })}
            monthLabel={monthLabel(FIXTURE_MONTH)}
            isCurrentMonth
            months={recentMonths(FIXTURE_MONTH, 13).map((key) => ({ key, label: monthLabel(key) }))}
            filter={{ month: FIXTURE_MONTH, storeId, employeeId }}
            branches={fixtureBranches}
            employees={fixtureEmployees.filter((e) => isOwner || e.storeId === managerStore)}
            storeNames={Object.fromEntries(fixtureBranches.map((b) => [b.id, b.name]))}
            employeeNames={Object.fromEntries(fixtureEmployees.map((e) => [e.id, e.name]))}
            isOwner={isOwner}
            sales={{ rows: visibleSales, total: empty ? 0 : isOwner ? 58 : visibleSales.length, page: 1, pageCount: empty || !isOwner ? 1 : 3 }}
            loadError={false}
            filterAction={BASE}
            filterHidden={{ view: "sales", role, ...(state !== "full" ? { state } : {}) }}
            ratesHref={href("settings")}
            newSaleHref={`${BASE}/new?role=${role}`}
            hrefForPage={(page) => href("sales", { page: String(page) })}
          />
        ) : null}
        {view === "stock" ? (
          <StockScreen
            snapshot={empty ? null : fixtureStock.snapshot}
            summary={empty ? null : fixtureStock.summary}
            unmatched={fixtureStock.unmatched}
            modelLabels={fixtureStock.modelLabels}
            branches={fixtureBranches}
            isOwner={isOwner}
            loadError={false}
          />
        ) : null}
        {view === "owed" ? (
          empty ? (
            <OwedScreen status="no_distributor" settingsHref={href("settings")} />
          ) : (
            <OwedScreen
              status="ready"
              year={2026}
              supplierName="מפיץ לדוגמה"
              lastCreditDate="2026-12-02"
              owed={state === "norate" ? { ...fixtureOwed, commission: null, expected: null, balance: null, state: "unknown" } : fixtureOwed}
              settingsHref={href("settings")}
            />
          )
        ) : null}
        {view === "settings" ? (
          <SettingsScreen
            today={FIXTURE_TODAY}
            models={empty ? [] : fixtureModels}
            rates={empty ? [] : rates}
            aliases={empty ? [] : fixtureAliases}
            suppliers={fixtureSuppliers}
            distributorSupplierId={empty ? null : 8}
            loadError={false}
          />
        ) : null}
      </Page>
    </PreviewShell>
  );
}
