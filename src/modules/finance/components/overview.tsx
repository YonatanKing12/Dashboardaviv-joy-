import Link from "next/link";
import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { ButtonLink, EmptyState, Page, Section, Stat, StatGroup } from "@/ui";
import { FinanceIcon } from "@/ui/icons";
import type { FinanceOverview, SupplierListItem } from "../types";
import { checksLabel, FinanceNav, Money, Notice, Row, weekdayName } from "./parts";

function SupplierLink({ supplier, base }: { supplier: SupplierListItem; base: string }) {
  const owesUs = supplier.balance < 0;
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={`${base}/suppliers/${supplier.id}`} className="-mx-2 block rounded-md px-2 hover:bg-sunken">
        <Row
          title={supplier.name}
          sub={owesUs ? "הספק חייב לנו" : undefined}
          end={<Money value={Math.abs(supplier.balance)} className={owesUs ? "text-accent" : "text-ink"} />}
        />
      </Link>
    </li>
  );
}

/** המסך הראשי של כספים: מה יוצא בשיקים, וכמה חייבים לכל ספק. */
export function OverviewScreen({ data, base }: { data: FinanceOverview; base: string }) {
  if (data.isEmpty) {
    return (
      <Page>
        <FinanceNav base={base} current="overview" />
        <EmptyState
          icon={<FinanceIcon />}
          title="עדיין אין שיקים במערכת"
          action={
            <ButtonLink href={`${base}/checks/import`} variant="primary">
              ייבוא שיקים מקומקס
            </ButtonLink>
          }
        >
          <p>היתרה של כל ספק נבנית מהשיקים שעוד לא נפרעו. מייבאים את קובץ השיקים מקומקס, או מוסיפים שיק ידנית במסך השיקים.</p>
        </EmptyState>
      </Page>
    );
  }

  const { week, month, nextDueDate } = data.upcoming;
  return (
    <Page>
      <FinanceNav base={base} current="overview" />

      <StatGroup className="grid-cols-2">
        <Stat
          size="lead"
          className="col-span-2"
          label="יוצא בשיקים בשבעת הימים הקרובים"
          value={formatShekel(week.total)}
          hint={
            week.count > 0
              ? checksLabel(week.count)
              : nextDueDate
                ? `אין שיקים השבוע. הבא יוצא ב-${formatDate(nextDueDate)}`
                : "אין שיקים בשלושים הימים הקרובים"
          }
        />
        <Stat label="בשלושים הימים הקרובים" value={formatShekel(month.total)} hint={checksLabel(month.count)} />
        <Stat label="סך החוב לספקים" value={formatShekel(data.totalDebt)} hint={`${formatNumber(data.suppliers.length)} ספקים`} />
      </StatGroup>

      {data.unlinked.count > 0 ? (
        <Notice>
          {data.unlinked.count === 1 ? "שיק פתוח אחד" : `${formatNumber(data.unlinked.count)} שיקים פתוחים`} על סך <Money value={data.unlinked.total} />{" "}
          {data.unlinked.count === 1 ? "לא מקושר לספק, ולכן לא נכלל" : "לא מקושרים לספק, ולכן לא נכללים"} ביתרות שלמטה.{" "}
          <Link href={`${base}/checks`} className="font-medium underline underline-offset-4">
            למסך השיקים
          </Link>
        </Notice>
      ) : null}

      {data.weekChecks.length > 0 ? (
        <Section
          title="השיקים של השבוע"
          aside={
            <Link href={`${base}/checks`} className="text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-ink">
              כל השיקים
            </Link>
          }
        >
          <ul>
            {data.weekChecks.map((check) => (
              <li key={check.id} className="border-b border-line last:border-b-0">
                <Row
                  title={check.partyName}
                  sub={
                    <>
                      {check.dueDate === data.today ? "היום" : weekdayName(check.dueDate)}, <span className="num">{formatDate(check.dueDate)}</span>
                    </>
                  }
                  end={<Money value={check.amount} />}
                />
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Section title="כמה חייבים לכל ספק">
        {data.suppliers.length > 0 ? (
          <ul>
            {data.suppliers.map((supplier) => (
              <SupplierLink key={supplier.id} supplier={supplier} base={base} />
            ))}
          </ul>
        ) : (
          <p className="text-ink-muted">אין כרגע חוב לאף ספק: אין שיקים פתוחים ואין תנועות ידניות.</p>
        )}
        <p className="max-w-prose text-sm text-ink-muted">
          החוב לספק הוא השיקים שלו שעוד לא נפרעו, ועוד תנועות שהוספת ידנית. שיק שתאריכו עבר נחשב ששולם.
        </p>
        {data.settled.length > 0 ? (
          <details className="group">
            <summary className="inline-flex min-h-touch cursor-pointer items-center text-sm font-medium text-ink-muted hover:text-ink">
              ספקים בלי יתרה (<span className="num">{formatNumber(data.settled.length)}</span>)
            </summary>
            <ul>
              {data.settled.map((supplier) => (
                <SupplierLink key={supplier.id} supplier={supplier} base={base} />
              ))}
            </ul>
          </details>
        ) : null}
      </Section>
    </Page>
  );
}
