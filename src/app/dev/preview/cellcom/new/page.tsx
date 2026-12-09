import { BackLink, Page } from "@/ui";
import type { RecordSaleResult } from "@/modules/cellcom/actions";
import { EmployeeSaleScreen } from "@/modules/cellcom/components/employee-sale-screen";
import type { SaleForEmployeeInput } from "@/modules/cellcom/components/sale-form";
import { checkSaleOwner, validateSale } from "@/modules/cellcom/domain/sale";
import { FIXTURE_TODAY, fixtureBranches, fixtureEmployees, fixtureFormModels, fixtureSales } from "@/modules/cellcom/fixtures";
import { PreviewShell, type PreviewLink } from "../preview-shell";

const BASE = "/dev/preview/cellcom/new";
const MANAGER_STORE = 1;

/**
 * במקום פעולת השרת האמיתית: אותם אימותים (מכירה, עובד וסניף), בלי מסד.
 * בתצוגה המקדימה אין משתמש מחובר, ולכן התפקיד נגזר מהקלט: בלי סניף = מנהל של סניף א.
 */
async function fakeSubmit(input: SaleForEmployeeInput): Promise<RecordSaleResult> {
  "use server";
  const employee = fixtureEmployees.find((e) => e.id === input.employeeId);
  const owner = checkSaleOwner({
    role: input.storeId === null ? "manager" : "owner",
    userStoreId: input.storeId === null ? MANAGER_STORE : null,
    employee: employee ? { id: employee.id, storeId: employee.storeId, isActive: true } : null,
    storeId: input.storeId,
    branchIds: new Set(fixtureBranches.map((b) => b.id)),
  });
  const checked = validateSale(input, {
    today: FIXTURE_TODAY,
    models: new Map(fixtureFormModels.map((m) => [m.key, m.label])),
    maxDaysBack: null,
  });
  if (!owner.ok || !checked.ok) {
    return { ok: false, message: "יש שדות שצריך לתקן", errors: { ...(checked.ok ? {} : checked.errors), ...(owner.ok ? {} : owner.errors) } };
  }
  if (fixtureSales.some((s) => s.status === "active" && s.serial === checked.sale.serial)) {
    return {
      ok: false,
      message: "המכשיר הזה כבר רשום כמכירה",
      errors: { imei: "ה-IMEI הזה כבר רשום כמכירה פעילה. אפשר למצוא אותה ברשימת העסקאות; אם היא שגויה, מבטלים אותה ורושמים מחדש" },
    };
  }
  return {
    ok: true,
    sale: { id: 999, modelText: checked.sale.model_text, amount: checked.sale.amount, imeiTail: checked.sale.serial.slice(-4) },
  };
}

/** תצוגה מקדימה של "מכירה בשביל עובד". ‎?role=owner|manager  ‎&state=empty|unready */
export default async function EmployeeSalePreviewPage({ searchParams }: { searchParams: Promise<{ role?: string; state?: string }> }) {
  const { role: roleText, state } = await searchParams;
  const role = roleText === "manager" ? "manager" : "owner";
  const isOwner = role === "owner";
  const links: PreviewLink[] = [
    { label: "בעלים", href: BASE, active: isOwner && !state },
    { label: "מנהל סניף", href: `${BASE}?role=manager`, active: !isOwner && !state },
    { label: "מנהל בלי עובדים", href: `${BASE}?role=manager&state=empty`, active: state === "empty" },
    { label: "מנהל בלי סניף", href: `${BASE}?role=manager&state=unready`, active: state === "unready" },
    { label: "מסך הניהול", href: `/dev/preview/cellcom?role=${role}`, active: false },
  ];

  return (
    <PreviewShell role={role} path="/cellcom" links={links}>
      <Page>
        <BackLink href={`/dev/preview/cellcom?role=${role}`}>מכירות סלקום</BackLink>
        <EmployeeSaleScreen
          ready={state !== "unready"}
          today={FIXTURE_TODAY}
          models={fixtureFormModels}
          employees={state === "empty" ? [] : fixtureEmployees.filter((e) => isOwner || e.storeId === MANAGER_STORE)}
          branches={isOwner ? fixtureBranches : []}
          branchName={isOwner ? null : "סניף א"}
          loadError={false}
          submit={fakeSubmit}
        />
      </Page>
    </PreviewShell>
  );
}
