import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AuditScreen } from "@/modules/settings/components/audit";
import { DataStatusScreen } from "@/modules/settings/components/data-status";
import { EmployeeEditScreen, EmployeesScreen } from "@/modules/settings/components/employees";
import { GeneralScreen } from "@/modules/settings/components/general";
import { SettingsHome } from "@/modules/settings/components/home";
import { StoreEditScreen, StoresScreen } from "@/modules/settings/components/stores";
import { UserEditScreen, UserNewScreen, UsersScreen } from "@/modules/settings/components/users";
import { parseAuditFilters } from "@/modules/settings/domain/audit";
import { summarizeDataStatus } from "@/modules/settings/domain/data-status";
import { cleanSearch } from "@/modules/settings/domain/employees";
import { buildAreas, buildAttention } from "@/modules/settings/domain/overview";
import {
  FIXTURE_ACTOR_ID,
  FIXTURE_NOW,
  fixtureAudit,
  fixtureDirectory,
  fixtureEmployees,
  fixturePending,
  fixtureSettings,
  fixtureStatusFailed,
  fixtureStatusOk,
  fixtureStores,
  fixtureUsers,
} from "@/modules/settings/fixtures";
import type { ActionResult } from "@/modules/settings/types";
import { AppShell } from "../../../../_shell/app-shell";

const BASE = "/dev/preview/settings";

async function noop() {
  "use server";
}

/** בתצוגה המקדימה שום דבר לא נשמר: הפעולה רק מחזירה הצלחה, או שגיאה לדוגמה. */
async function fakeSave(): Promise<ActionResult> {
  "use server";
  return { ok: true };
}
async function fakeFail(): Promise<ActionResult> {
  "use server";
  return { ok: false, message: "זה הבעלים הפעיל האחרון. קודם תן תפקיד בעלים למישהו אחר." };
}

/**
 * תצוגה מקדימה של כל עמודי ההגדרות עם נתוני דוגמה, בלי מסד ובלי כניסה.
 * אותם רכיבים של העמודים האמיתיים. מצבים: ?state=empty, ?state=failed, ?state=pending, ?state=error
 */
export default async function SettingsPreview({
  params,
  searchParams,
}: {
  params: Promise<{ slug?: string[] }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [{ slug = [] }, query] = await Promise.all([params, searchParams]);
  const [area, item] = slug;
  const empty = query.state === "empty";
  const action = query.state === "error" ? fakeFail : fakeSave;
  const status = query.state === "failed" ? fixtureStatusFailed : fixtureStatusOk;
  const pending = query.state === "pending" ? fixturePending : null;

  let screen: ReactNode;
  if (!area) {
    const summary = summarizeDataStatus(empty ? null : status, FIXTURE_NOW);
    const stores = empty ? [] : fixtureStores;
    screen = (
      <SettingsHome
        basePath={BASE}
        attention={buildAttention(stores, summary)}
        areas={buildAreas({ users: fixtureUsers, stores, status: summary })}
      />
    );
  } else if (area === "users" && !item) {
    screen = <UsersScreen basePath={BASE} users={fixtureUsers} stores={fixtureStores} pending={pending} />;
  } else if (area === "users" && item === "new") {
    screen = (
      <UserNewScreen
        basePath={BASE}
        users={fixtureUsers}
        stores={fixtureStores}
        employees={fixtureEmployees}
        pending={pending}
        preselected={query.account}
        action={action}
      />
    );
  } else if (area === "users" && item) {
    const user = fixtureUsers.find((u) => u.user_id === item);
    if (!user) notFound();
    screen = (
      <UserEditScreen
        basePath={BASE}
        user={user}
        users={fixtureUsers}
        stores={fixtureStores}
        employees={fixtureEmployees}
        actorId={FIXTURE_ACTOR_ID}
        action={action}
      />
    );
  } else if (area === "employees" && !item) {
    const search = cleanSearch(query.q);
    const showInactive = query.inactive === "1";
    const rows = empty
      ? []
      : fixtureEmployees.filter((e) => (showInactive || e.is_active) && e.full_name.includes(search));
    screen = (
      <EmployeesScreen
        basePath={BASE}
        result={{ rows, page: 1, hasNext: rows.length > 5 }}
        stores={fixtureStores}
        linkedEmployeeIds={fixtureUsers.flatMap((u) => (u.employee_id === null ? [] : [u.employee_id]))}
        search={search}
        showInactive={showInactive}
      />
    );
  } else if (area === "employees" && item === "new") {
    screen = <EmployeeEditScreen basePath={BASE} stores={fixtureStores} action={action} />;
  } else if (area === "employees" && item) {
    const employee = fixtureEmployees.find((e) => String(e.id) === item);
    if (!employee) notFound();
    screen = (
      <EmployeeEditScreen
        basePath={BASE}
        employee={employee}
        stores={fixtureStores}
        linkedUser={fixtureUsers.find((u) => u.employee_id === employee.id)}
        action={action}
      />
    );
  } else if (area === "stores" && !item) {
    screen = <StoresScreen basePath={BASE} stores={empty ? [] : fixtureStores} />;
  } else if (area === "stores" && item) {
    const store = fixtureStores.find((s) => String(s.id) === item);
    if (!store) notFound();
    screen = <StoreEditScreen basePath={BASE} store={store} stores={fixtureStores} action={action} />;
  } else if (area === "audit") {
    const filters = parseAuditFilters(query);
    screen = (
      <AuditScreen
        basePath={BASE}
        result={{ rows: empty ? [] : fixtureAudit, page: filters.page, hasNext: !empty }}
        directory={fixtureDirectory}
        filters={filters}
      />
    );
  } else if (area === "data") {
    screen = <DataStatusScreen basePath={BASE} status={empty ? null : status} now={FIXTURE_NOW} />;
  } else if (area === "general") {
    screen = <GeneralScreen basePath={BASE} settings={empty ? [] : fixtureSettings} action={action} />;
  } else {
    notFound();
  }

  return (
    <AppShell
      user={{ name: "בעלים לדוגמה", email: "owner@example.com", role: "owner" }}
      dataAsOf={new Date("2026-12-09T10:00:00Z")}
      signOutAction={noop}
      pathOverride="/settings"
    >
      {screen}
    </AppShell>
  );
}
