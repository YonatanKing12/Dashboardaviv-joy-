import { formatDate, formatShekel } from "@/lib/format";
import { Badge, DataList, Section, type DataListColumn } from "@/ui";
import { rateForDate } from "../domain/commission";
import type { CellcomAliasRow, CellcomModelRow, CellcomRateRow, Named } from "../types";
import {
  AddModelsForm,
  DeleteAliasButton,
  DeleteRateButton,
  DistributorForm,
  ModelActiveToggle,
  RateForm,
} from "./settings-forms";

type Props = {
  today: string;
  models: CellcomModelRow[];
  rates: CellcomRateRow[];
  aliases: CellcomAliasRow[];
  suppliers: Named[];
  distributorSupplierId: number | null;
  loadError: boolean;
};

/** הגדרות סלקום, לבעלים: תעריף העמלה, הדגמים שבטופס, שיוכי שמות, והמפיץ. */
export function SettingsScreen({ today, models, rates, aliases, suppliers, distributorSupplierId, loadError }: Props) {
  const current = rateForDate(rates, today);
  const currentFrom = rates.filter((r) => r.valid_from <= today).sort((a, b) => b.valid_from.localeCompare(a.valid_from))[0]?.valid_from;
  const labelOf = (key: string) => models.find((m) => m.key === key)?.label ?? key;

  const rateColumns: Array<DataListColumn<CellcomRateRow>> = [
    {
      key: "from",
      header: "חל מתאריך",
      primary: true,
      cell: (rate) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="num">{formatDate(rate.valid_from)}</span>
          {rate.valid_from === currentFrom ? <Badge tone="positive">בתוקף</Badge> : null}
          {rate.valid_from > today ? <Badge>עתידי</Badge> : null}
        </span>
      ),
    },
    { key: "amount", header: "עמלה ליחידה", numeric: true, cell: (rate) => <bdi>{formatShekel(rate.amount_per_unit, { agorot: true })}</bdi> },
    { key: "action", header: "פעולה", cell: (rate) => <DeleteRateButton validFrom={rate.valid_from} /> },
  ];

  const aliasColumns: Array<DataListColumn<CellcomAliasRow>> = [
    { key: "alias", header: "השם בדוח המלאי", primary: true, cell: (alias) => <span className="break-words">{alias.note ?? alias.alias_key}</span> },
    { key: "model", header: "נספר כדגם", cell: (alias) => labelOf(alias.model_key) },
    { key: "action", header: "פעולה", cell: (alias) => <DeleteAliasButton aliasKey={alias.alias_key} /> },
  ];

  return (
    <>
      {loadError ? (
        <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          חלק מההגדרות לא נטענו. כדאי לרענן את המסך לפני שמשנים משהו.
        </p>
      ) : null}

      <Section title="עמלה ליחידה">
        {current === null ? (
          <p className="max-w-prose rounded-md bg-warning-soft px-4 py-3 text-sm text-warning">
            לא הוגדר תעריף. העמלה היא הרווח של העסק מכל מכירת סלקום; עד שיוקלד תעריף, המערכת לא מציגה עמלה צפויה ולא מחשבת מה
            חייבים לעסק.
          </p>
        ) : (
          <p className="text-ink">
            התעריף היום: <bdi className="num text-xl font-medium">{formatShekel(current, { agorot: true })}</bdi> ליחידה
          </p>
        )}
        <RateForm today={today} />
        {rates.length > 0 ? (
          <>
            <p className="max-w-prose text-sm text-ink-muted">
              כל מכירה מחושבת לפי התעריף שהיה בתוקף ביום שלה. כשהעמלה משתנה מוסיפים תעריף חדש עם תאריך, ולא מוחקים את הישן.
            </p>
            <DataList caption="תעריפי עמלה" columns={rateColumns} rows={rates} rowKey={(rate) => rate.valid_from} />
          </>
        ) : null}
      </Section>

      <Section title="הדגמים בטופס של הסוכנים">
        {models.length > 0 ? (
          <p className="max-w-prose text-sm text-ink-muted">
            המחיר שליד כל דגם ממלא את שדה הסכום בטופס, והסוכן יכול לשנות אותו. דגם מוסתר לא מופיע בטופס, והמכירות שלו נשמרות.
          </p>
        ) : null}
        {models.length === 0 ? (
          <p className="max-w-prose text-ink-muted">
            עוד אין דגמים. בלי רשימה, סוכן יכול לבחור רק &quot;אחר&quot;, ומכירות כאלה לא מופחתות מהמלאי.
          </p>
        ) : (
          <ul className="flex flex-col" aria-label="דגמים">
            {models.map((model) => (
              <li key={model.key} className="flex items-center gap-3 border-b border-line py-1.5 last:border-b-0">
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2">
                  <span className={model.is_active ? "break-words text-ink" : "break-words text-ink-muted"}>{model.label}</span>
                  {model.is_active ? null : <Badge>מוסתר</Badge>}
                </span>
                {model.sale_price === null ? (
                  <span className="shrink-0 text-sm text-ink-muted">בלי מחיר</span>
                ) : (
                  <bdi className="num shrink-0 text-sm text-ink-muted">{formatShekel(model.sale_price)}</bdi>
                )}
                <ModelActiveToggle modelKey={model.key} label={model.label} isActive={model.is_active} />
              </li>
            ))}
          </ul>
        )}
        <AddModelsForm />
      </Section>

      {aliases.length > 0 ? (
        <Section title="שמות מדוח המלאי ששויכו לדגם">
          <DataList caption="שיוכי שמות" columns={aliasColumns} rows={aliases} rowKey={(alias) => alias.alias_key} />
        </Section>
      ) : null}

      <Section title="המפיץ">
        <p className="max-w-prose text-sm text-ink-muted">
          לפי הספק הזה המערכת מחשבת במסך &quot;חייבים לנו&quot; כמה זיכויים התקבלו מול מה שצפוי.
        </p>
        <DistributorForm suppliers={suppliers} current={distributorSupplierId} />
      </Section>
    </>
  );
}
