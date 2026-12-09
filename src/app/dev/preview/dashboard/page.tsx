import Link from "next/link";
import { isRole, type Role } from "@/lib/auth/roles";
import { cx } from "@/lib/cx";
import { CompassScreen } from "@/modules/dashboard/components/compass-screen";
import { FIXTURE_CASES, fixtureCompass, isFixtureCase, type FixtureCase } from "@/modules/dashboard/fixtures";
import { Page } from "@/ui";
import { AppShell } from "../../../_shell/app-shell";

async function noop() {
  "use server";
}

const BASE = "/dev/preview/dashboard";
const ROLES: Array<{ role: Role; label: string }> = [
  { role: "owner", label: "בעלים" },
  { role: "manager", label: "מנהל סניף" },
];

function Chip({ href, active, children }: { href: string; active: boolean; children: string }) {
  return (
    <Link
      href={href}
      className={cx(
        "inline-flex min-h-touch items-center rounded-full px-4 text-sm font-medium",
        active ? "bg-ink text-bg" : "bg-sunken text-ink-muted",
      )}
    >
      {children}
    </Link>
  );
}

/**
 * תצוגה מקדימה של המצפן עם נתוני דוגמה, בלי מסד ובלי כניסה. בהרצת פיתוח בלבד.
 * ‎/dev/preview/dashboard?role=manager&case=normal&month=2026-11&branch=3&bare=1
 */
export default async function DashboardPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; case?: string; month?: string; branch?: string; bare?: string }>;
}) {
  const params = await searchParams;
  const role: Role = isRole(params.role) && params.role === "manager" ? "manager" : "owner";
  const variant: FixtureCase = isFixtureCase(params.case) ? params.case : "normal";
  const bare = params.bare === "1";
  const keep: Record<string, string> = { role, case: variant, ...(bare ? { bare: "1" } : {}) };

  const result = fixtureCompass({ role, variant, month: params.month, branch: params.branch });

  return (
    <AppShell
      user={{ name: "משתמש לדוגמה", email: "user@example.com", role }}
      dataAsOf={variant === "empty" ? null : new Date("2026-12-08T04:30:00Z")}
      signOutAction={noop}
      pathOverride="/"
    >
      <Page>
        {bare ? null : (
          <nav aria-label="מה להציג בתצוגה המקדימה" className="flex flex-col gap-2 border-b border-line pb-4">
            <div className="flex flex-wrap gap-2">
              {ROLES.map((r) => (
                <Chip key={r.role} href={`${BASE}?role=${r.role}&case=${variant}`} active={r.role === role}>
                  {r.label}
                </Chip>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(FIXTURE_CASES) as FixtureCase[]).map((key) => (
                <Chip key={key} href={`${BASE}?role=${role}&case=${key}`} active={key === variant}>
                  {FIXTURE_CASES[key]}
                </Chip>
              ))}
            </div>
          </nav>
        )}
        <CompassScreen result={result} base={BASE} keep={keep} />
      </Page>
    </AppShell>
  );
}
