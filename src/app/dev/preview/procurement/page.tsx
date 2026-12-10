import Link from "next/link";
import { cx } from "@/lib/cx";
import { OrderView } from "@/modules/procurement/components/order-view";
import { OrdersView } from "@/modules/procurement/components/orders-view";
import { ExcludedList } from "@/modules/procurement/components/excluded-list";
import { ProcurementNav, type ProcurementTab } from "@/modules/procurement/components/procurement-nav";
import { SettingsForm } from "@/modules/procurement/components/settings-form";
import { StuckView } from "@/modules/procurement/components/stuck-view";
import { SupplierSuggestionView } from "@/modules/procurement/components/supplier-suggestion-view";
import { SuppliersView } from "@/modules/procurement/components/suppliers-view";
import {
  fixtureExcluded,
  fixtureOrder,
  fixtureOrders,
  fixtureSettings,
  fixtureStuck,
  fixtureSuggestion,
  fixtureSuppliers,
  fixtureSuppliersEmpty,
} from "@/modules/procurement/fixtures";
import { Page, Section } from "@/ui";
import { AppShell } from "../../../_shell/app-shell";

async function noop() {
  "use server";
}

const BASE = "/dev/preview/procurement";
const VIEWS = ["suppliers", "suggestion", "orders", "order", "stuck", "settings", "missing", "empty", "unclassified", "unclassified-stuck"] as const;
type View = (typeof VIEWS)[number];

const VIEW_LABELS: Record<View, string> = {
  suppliers: "ספקים",
  suggestion: "הצעה לספק",
  orders: "הזמנות",
  order: "הזמנה",
  stuck: "עודפים",
  settings: "הגדרות",
  missing: "הגדרה חסרה",
  empty: "ריק",
  unclassified: "מחסנים לא מסווגים",
  "unclassified-stuck": "עודפים, לא מסווגים",
};

const TAB_OF: Record<View, ProcurementTab> = {
  suppliers: "order",
  suggestion: "order",
  empty: "order",
  unclassified: "order",
  "unclassified-stuck": "stuck",
  orders: "orders",
  order: "orders",
  stuck: "stuck",
  settings: "settings",
  missing: "settings",
};

const VIEW_OF_TAB: Record<ProcurementTab, View> = { order: "suppliers", orders: "orders", stuck: "stuck", settings: "settings" };

/**
 * תצוגה מקדימה של מסכי הרכש עם נתוני דוגמה, בלי מסד ובלי כניסה. רק בהרצת פיתוח.
 * ‎/dev/preview/procurement?view=suggestion
 */
export default async function ProcurementPreview({ searchParams }: { searchParams: Promise<{ view?: string; role?: string }> }) {
  const params = await searchParams;
  const view: View = VIEWS.includes(params.view as View) ? (params.view as View) : "suppliers";
  const role = params.role === "buyer" ? "buyer" : "owner";

  return (
    <AppShell
      user={{ name: "משתמש לדוגמה", email: "user@example.com", role }}
      dataAsOf={new Date()}
      signOutAction={noop}
      pathOverride="/procurement"
    >
      <Page>
        <nav aria-label="מסך לתצוגה" className="flex flex-wrap gap-2 print:hidden">
          {VIEWS.map((v) => (
            <Link
              key={v}
              href={`${BASE}?view=${v}`}
              className={cx("inline-flex min-h-9 items-center rounded-full px-3 text-xs font-medium", v === view ? "bg-ink text-bg" : "bg-sunken text-ink-muted")}
            >
              {VIEW_LABELS[v]}
            </Link>
          ))}
        </nav>
        <ProcurementNav active={TAB_OF[view]} hrefFor={(tab) => `${BASE}?view=${VIEW_OF_TAB[tab]}`} />
        {view === "suppliers" ? <SuppliersView data={fixtureSuppliers()} supplierHref={() => `${BASE}?view=suggestion`} /> : null}
        {view === "empty" ? <SuppliersView data={fixtureSuppliersEmpty()} /> : null}
        {view === "unclassified" ? (
          <SuppliersView data={fixtureSuppliersEmpty()} stores={{ unclassified: 30, canClassify: role === "owner" }} />
        ) : null}
        {view === "unclassified-stuck" ? (
          <StuckView
            data={{ ...fixtureStuck(), lines: [], totals: { ...fixtureStuck().totals, items: 0 } }}
            stores={{ unclassified: 30, canClassify: role === "owner" }}
          />
        ) : null}
        {view === "suggestion" ? <SupplierSuggestionView data={fixtureSuggestion(1)} /> : null}
        {view === "orders" ? <OrdersView data={fixtureOrders()} /> : null}
        {view === "order" ? <OrderView order={fixtureOrder()} /> : null}
        {view === "stuck" ? <StuckView data={fixtureStuck()} /> : null}
        {view === "settings" || view === "missing" ? (
          <>
            <SettingsForm data={fixtureSettings(role === "owner", view === "missing")} />
            <Section title="פריטים שלא מזמינים יותר">
              <ExcludedList data={fixtureExcluded(view === "missing")} />
            </Section>
          </>
        ) : null}
      </Page>
    </AppShell>
  );
}
