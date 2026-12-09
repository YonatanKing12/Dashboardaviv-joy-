import Link from "next/link";
import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { EmptyState, Stat, StatGroup } from "@/ui";
import { CellcomIcon } from "@/ui/icons";
import type { OwedSummary } from "../domain/owed";

type Props = { settingsHref: string } & (
  | { status: "no_distributor" }
  | { status: "error" }
  | { status: "ready"; year: number; supplierName: string | null; owed: OwedSummary; lastCreditDate: string | null }
);

/** מה המפיץ חייב לעסק מתחילת השנה: זיכוי צפוי מול זיכויים שהתקבלו. */
export function OwedScreen(props: Props) {
  if (props.status === "error") {
    return (
      <EmptyState icon={<CellcomIcon />} title="החישוב לא נטען">
        <p>לא הצלחנו לקרוא את המכירות או את הזיכויים. כדאי לרענן את המסך.</p>
      </EmptyState>
    );
  }
  if (props.status === "no_distributor") {
    return (
      <EmptyState
        icon={<CellcomIcon />}
        title="עוד לא נקבע מי המפיץ"
        action={
          <Link href={props.settingsHref} className="font-medium text-ink underline underline-offset-4">
            בחירת המפיץ
          </Link>
        }
      >
        <p>כדי לחשב כמה חייבים לעסק, המערכת צריכה לדעת איזה ספק מזכה על מכירות סלקום.</p>
        <p>בוחרים אותו פעם אחת מרשימת הספקים, והחישוב יופיע כאן.</p>
      </EmptyState>
    );
  }

  const { owed, year } = props;
  const supplier = props.supplierName ?? "המפיץ";
  const lead =
    owed.state === "unknown" ? (
      <div className="flex min-w-0 flex-col">
        <dt className="text-base text-ink-muted">{supplier} חייב לעסק</dt>
        <dd className="mt-1 text-xl font-medium text-warning">אי אפשר לחשב בלי תעריף עמלה</dd>
        <dd className="mt-1 text-xs text-ink-muted">
          {owed.commission === null ? "לא הוגדר תעריף עמלה." : "לחלק מהמכירות השנה אין תעריף שחל עליהן."}{" "}
          <Link href={props.settingsHref} className="font-medium text-ink underline underline-offset-4">
            הגדרת תעריף
          </Link>
        </dd>
      </div>
    ) : (
      <Stat
        size="lead"
        label={owed.state === "overpaid" ? `התקבל מ${supplier} יותר מהצפוי` : `${supplier} חייב לעסק`}
        value={formatShekel(Math.abs(owed.balance ?? 0))}
        tone={owed.state === "owed" ? "warning" : "default"}
        hint={
          owed.state === "settled"
            ? "כל הזיכוי הצפוי התקבל"
            : owed.state === "overpaid"
              ? "כדאי לבדוק שלא חסרות מכירות ברישום"
              : `מתחילת ${year}`
        }
      />
    );

  return (
    <div className="flex flex-col gap-8">
      <StatGroup className="grid-cols-2 md:grid-cols-3">
        <div className="col-span-2 md:col-span-1">{lead}</div>
        <Stat
          label="זיכוי צפוי"
          value={formatShekel(owed.expected)}
          hint={owed.expected === null ? "חסר תעריף עמלה" : "מחירי המכירה ועוד העמלה"}
        />
        <Stat
          label="זיכויים שהתקבלו"
          value={formatShekel(owed.received)}
          hint={props.lastCreditDate ? `האחרון ב-${formatDate(props.lastCreditDate)}` : "לא נרשמו זיכויים השנה"}
        />
      </StatGroup>
      <div className="max-w-prose text-sm text-ink-muted">
        <p>
          איך זה מחושב: מתחילת <span className="num">{year}</span> נרשמו{" "}
          <span className="num">{formatNumber(owed.units)}</span> מכירות בסכום של <bdi className="num">{formatShekel(owed.salesAmount)}</bdi>
          {owed.commission !== null ? (
            <>
              , והעמלה עליהן היא <bdi className="num">{formatShekel(owed.commission)}</bdi>
            </>
          ) : null}
          . מזה מורידים את הודעות הזיכוי המאושרות של {supplier} שנרשמו בכספים.
        </p>
        <p className="mt-2">זיכוי שעוד לא הוקלד או לא אושר במסך הכספים לא נספר כאן.</p>
      </div>
    </div>
  );
}
