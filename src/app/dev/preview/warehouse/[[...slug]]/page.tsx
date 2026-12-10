import Link from "next/link";
import { notFound } from "next/navigation";
import { isRole } from "@/lib/auth/roles";
import { cx } from "@/lib/cx";
import { HistoryScreen } from "@/modules/warehouse/components/history-screen";
import { hrefWith } from "@/modules/warehouse/components/href";
import { MinMaxScreen } from "@/modules/warehouse/components/minmax-screen";
import { idParam, pageParam, textParam, type RawParams } from "@/modules/warehouse/components/params";
import { TransfersScreen } from "@/modules/warehouse/components/transfers-screen";
import { WarehouseNav } from "@/modules/warehouse/components/warehouse-nav";
import { buildTransferView } from "@/modules/warehouse/domain/view";
import {
  DEPARTMENTS,
  LIVE_LINES,
  REPORTS,
  SHORTAGE_COUNT,
  STOCK_DATE,
  STORES,
  minMaxFixture,
  savedLines,
} from "@/modules/warehouse/fixtures";
import { EmptyState, Page } from "@/ui";
import { WarehouseIcon } from "@/ui/icons";
import { AppShell } from "../../../../_shell/app-shell";

const BASE = "/dev/preview/warehouse";

async function noop() {
  "use server";
}
async function ok() {
  "use server";
  return { ok: true as const };
}
async function saved() {
  "use server";
  return { ok: true as const, id: 12 };
}

const STATES = [
  { id: "", label: "רגיל" },
  { id: "saved", label: "דוח של היום" },
  { id: "empty", label: "אין מה להעביר" },
  { id: "nostock", label: "אין מלאי" },
  { id: "nosetup", label: "אין הגדרות" },
  { id: "unclassified", label: "אף מחסן לא מסווג" },
  { id: "unclassified-buyer", label: "לא מסווג, קניין" },
  { id: "some-unclassified", label: "חלק לא מסווגים" },
  { id: "manager", label: "מנהל סניף" },
  { id: "manager-empty", label: "מנהל, בלי דוח" },
];

/**
 * תצוגה מקדימה של מודול המחסנים, עם נתוני דוגמה ובלי מסד.
 * ‎/dev/preview/warehouse, ‎/reports, ‎/reports/12, ‎/minmax. מצבים: ‎?state=
 */
export default async function WarehousePreviewPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<RawParams>;
}) {
  const slug = (await params).slug ?? [];
  const query = await searchParams;
  const state = textParam(query, "state");
  const role = isRole(query.role) ? query.role : state.startsWith("manager") ? "manager" : "owner";
  const isManager = role === "manager";
  const canEdit = !isManager;
  const actions = { save: saved, setDone: ok, remove: ok };
  const storeId = isManager ? null : idParam(query, "store");
  const departmentId = idParam(query, "dept");

  let active: "today" | "reports" | "minmax" = "today";
  let content;

  if (slug.length === 0) {
    const common = {
      basePath: BASE,
      path: BASE,
      isToday: true,
      canEdit,
      stores: STORES,
      departments: DEPARTMENTS,
      storeId,
      departmentId,
      lockedStore: isManager,
      actions,
    };
    if (state === "manager-empty") {
      content = (
        <EmptyState icon={<WarehouseIcon />} title="עוד אין רשימת העברות לסניף שלך">
          <p>הרכש שומר רשימת העברות אחרי שהמלאי מתעדכן. כשתישמר רשימה שיש בה העברות אל הסניף שלך או ממנו, היא תופיע כאן.</p>
        </EmptyState>
      );
    } else if (state === "saved" || isManager) {
      // מנהל של סניף ב רואה רק מה שהסניף שלו מקבל או שולח.
      const lines = savedLines(3).filter((l) => !isManager || l.toStoreId === 2 || l.fromStoreId === 2);
      content = (
        <TransfersScreen
          {...common}
          mode="saved"
          stockDate={STOCK_DATE}
          report={REPORTS[0]!}
          view={buildTransferView(lines, STORES, { storeId, departmentId }, pageParam(query))}
          totalBeforeFilter={lines.length}
          shortageCount={null}
          hasDefaults
          hasCentral
        />
      );
    } else {
      // המצב האמיתי לפני שהבעלים מסווג מחסנים: כולם "לא מסווג", ולכן אף אחד לא משתתף.
      const noneClassified = state.startsWith("unclassified");
      const lines = state === "" || state === "some-unclassified" ? LIVE_LINES : [];
      content = (
        <TransfersScreen
          {...common}
          stores={noneClassified ? STORES.map((s) => ({ ...s, role: "excluded" as const })) : STORES}
          unclassifiedStores={noneClassified ? 30 : state === "some-unclassified" ? 2 : 0}
          canClassify={state !== "unclassified-buyer"}
          mode="live"
          stockDate={state === "nostock" ? null : STOCK_DATE}
          report={null}
          view={buildTransferView(lines, STORES, { storeId, departmentId }, pageParam(query))}
          totalBeforeFilter={lines.length}
          shortageCount={state === "" ? SHORTAGE_COUNT : 0}
          hasDefaults={state !== "nosetup" && !noneClassified}
          hasCentral={!noneClassified}
        />
      );
    }
  } else if (slug[0] === "reports" && slug.length === 1) {
    active = "reports";
    content = (
      <HistoryScreen
        basePath={BASE}
        reports={state === "empty" ? [] : REPORTS}
        page={1}
        pageCount={state === "empty" ? 1 : 3}
        canEdit={canEdit}
      />
    );
  } else if (slug[0] === "reports" && slug.length === 2) {
    active = "reports";
    const report = REPORTS.find((r) => String(r.id) === slug[1]) ?? REPORTS[0]!;
    const lines = savedLines(report.id === 11 ? "all" : report.id === 10 ? "none" : 3);
    content = (
      <TransfersScreen
        basePath={BASE}
        path={`${BASE}/reports/${report.id}`}
        mode="saved"
        isToday={false}
        canEdit={canEdit}
        stockDate={report.stockDate}
        report={report}
        view={buildTransferView(lines, STORES, { storeId, departmentId }, pageParam(query))}
        totalBeforeFilter={lines.length}
        stores={STORES}
        departments={DEPARTMENTS}
        storeId={storeId}
        departmentId={departmentId}
        lockedStore={isManager}
        shortageCount={null}
        hasDefaults
        hasCentral
        actions={actions}
      />
    );
  } else if (slug[0] === "minmax" && slug.length === 1) {
    active = "minmax";
    const data = minMaxFixture({
      query: textParam(query, "q"),
      productId: idParam(query, "product"),
      canEdit,
    });
    content = (
      <MinMaxScreen
        basePath={BASE}
        data={state === "empty" ? { ...data, base: { ...data.base, defaults: [] }, overrides: [] } : data}
        actions={{ save: ok, remove: ok }}
      />
    );
  } else {
    notFound();
  }

  return (
    <AppShell
      user={{ name: "משתמש לדוגמה", email: "user@example.com", role }}
      dataAsOf={new Date(`${STOCK_DATE}T23:30:00+02:00`)}
      signOutAction={noop}
      pathOverride="/warehouse"
    >
      <Page>
        <nav aria-label="מצב לתצוגה" className="flex flex-wrap gap-2 border-b border-dashed border-line-strong pb-4">
          {STATES.map((s) => (
            <Link
              key={s.id}
              href={hrefWith(BASE, { state: s.id })}
              className={cx(
                "inline-flex min-h-9 items-center rounded-full px-3 text-xs font-medium",
                slug.length === 0 && s.id === state ? "bg-ink text-bg" : "bg-sunken text-ink-muted",
              )}
            >
              {s.label}
            </Link>
          ))}
        </nav>
        <WarehouseNav basePath={BASE} active={active} />
        {content}
      </Page>
    </AppShell>
  );
}
