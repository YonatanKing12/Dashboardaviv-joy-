import { Page } from "@/ui";
import type { RecordSaleResult } from "@/modules/cellcom/actions";
import { AgentSaleScreen } from "@/modules/cellcom/components/agent-sale-screen";
import { validateSale, type SaleInput } from "@/modules/cellcom/domain/sale";
import { FIXTURE_TODAY, fixtureFormModels, fixtureMySales } from "@/modules/cellcom/fixtures";
import { PreviewShell, type PreviewLink } from "../preview-shell";

const BASE = "/dev/preview/cellcom/portal";

/** במקום פעולת השרת האמיתית: אותו אימות, בלי מסד. IMEI שכבר ברשימת הדוגמה מחזיר שגיאת כפילות. */
async function fakeSubmit(input: SaleInput): Promise<RecordSaleResult> {
  "use server";
  const checked = validateSale(input, {
    today: FIXTURE_TODAY,
    models: new Map(fixtureFormModels.map((m) => [m.key, m.label])),
  });
  if (!checked.ok) return { ok: false, message: "יש שדות שצריך לתקן", errors: checked.errors };
  if (fixtureMySales.some((s) => s.serial === checked.sale.serial)) {
    return {
      ok: false,
      message: "המכשיר הזה כבר רשום כמכירה",
      errors: { imei: "ה-IMEI הזה כבר נרשם כמכירה, אצלך או אצל סוכן אחר. אם הקלדת נכון, צריך לפנות למנהל הסניף" },
    };
  }
  return {
    ok: true,
    sale: { id: 999, modelText: checked.sale.model_text, amount: checked.sale.amount, imeiTail: checked.sale.serial.slice(-4) },
  };
}

/** תצוגה מקדימה של מסך הסוכן. ‎?state=empty|unready */
export default async function PortalCellcomPreviewPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state } = await searchParams;
  const links: PreviewLink[] = [
    { label: "עם מכירות היום", href: BASE, active: !state },
    { label: "בלי מכירות ובלי דגמים", href: `${BASE}?state=empty`, active: state === "empty" },
    { label: "משתמש לא משויך", href: `${BASE}?state=unready`, active: state === "unready" },
    { label: "מסך הניהול", href: "/dev/preview/cellcom", active: false },
  ];

  return (
    <PreviewShell role="agent" path="/portal" links={links}>
      <Page>
        <AgentSaleScreen
          ready={state !== "unready"}
          today={FIXTURE_TODAY}
          models={state === "empty" ? [] : fixtureFormModels}
          todaySales={state === "empty" ? [] : fixtureMySales}
          loadError={false}
          submit={fakeSubmit}
        />
      </Page>
    </PreviewShell>
  );
}
