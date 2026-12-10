import Link from "next/link";
import { MODULES, moduleForPath } from "@/lib/auth/permissions";
import { isRole, ROLE_LABELS, ROLES } from "@/lib/auth/roles";
import { cx } from "@/lib/cx";
import { EmptyState, Page } from "@/ui";
import { MODULE_ICONS } from "@/ui/icons";
import { AppShell } from "../../_shell/app-shell";

async function noop() {
  "use server";
}

/**
 * תצוגה מקדימה של המעטפת לכל תפקיד, בלי מסד ובלי כניסה.
 * ‎/dev/shell?role=manager&path=/payroll  ‎&asof=0 | failed | partial | late
 */
export default async function DevShellPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; path?: string; asof?: string }>;
}) {
  const params = await searchParams;
  const role = isRole(params.role) ? params.role : "owner";
  const allowed = MODULES.filter((m) => m.roles.includes(role));
  const current = allowed.find((m) => m.path === params.path) ?? allowed[0];
  const path = current?.path ?? "/";
  const Icon = MODULE_ICONS[moduleForPath(path)?.key ?? "dashboard"];

  const asOf = new Date();
  if (params.asof === "late") asOf.setDate(asOf.getDate() - 4);

  return (
    <AppShell
      user={{ name: "משתמש לדוגמה", email: "user@example.com", role }}
      dataAsOf={params.asof === "0" ? null : asOf}
      lastRunStatus={params.asof === "failed" ? "failed" : params.asof === "partial" ? "partial" : "success"}
      signOutAction={noop}
      pathOverride={path}
    >
      <Page>
        <nav aria-label="תפקיד לתצוגה" className="flex flex-wrap gap-2">
          {ROLES.map((r) => (
            <Link
              key={r}
              href={`/dev/shell?role=${r}`}
              className={cx(
                "inline-flex min-h-touch items-center rounded-full px-4 text-sm font-medium",
                r === role ? "bg-ink text-bg" : "bg-sunken text-ink-muted",
              )}
            >
              {ROLE_LABELS[r]}
            </Link>
          ))}
        </nav>
        <EmptyState icon={<Icon />} title="תצוגה מקדימה של המעטפת">
          <p>כך נראים הניווט והכותרת לתפקיד {ROLE_LABELS[role]}. הניווט מציג רק את המסכים שהתפקיד רשאי לראות.</p>
          <p>
            המסכים של התפקיד:{" "}
            {allowed.map((m, i) => (
              <span key={m.key}>
                {i > 0 ? ", " : ""}
                <Link className="underline underline-offset-4" href={`/dev/shell?role=${role}&path=${m.path}`}>
                  {m.label}
                </Link>
              </span>
            ))}
          </p>
        </EmptyState>
      </Page>
    </AppShell>
  );
}
