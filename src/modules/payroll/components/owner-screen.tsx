import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate, formatShekel } from "@/lib/format";
import { Badge, ButtonLink, DataList, EmptyState, Section, Stat, StatGroup, type DataListColumn } from "@/ui";
import { PayrollIcon } from "@/ui/icons";
import type { summarize } from "../domain/payroll";
import { monthLabel } from "../domain/rules";
import type { PayrollRow, PeriodView } from "../types";
import { SCOPE_LABELS, STATUS_LABELS } from "./display";

/** שורת התקופה: איזה חודש, באיזה מצב, ועד מתי יש נתונים. */
export function PeriodLine({ period, children }: { period: PeriodView; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
      <span className="text-base font-bold text-ink">{monthLabel(period.month)}</span>
      <Badge tone={period.status === "active" ? "positive" : "neutral"}>{STATUS_LABELS[period.status]}</Badge>
      {period.status === "closed" ? (
        <span>התוצאות קפואות מאז {formatDate(period.closedAt)}</span>
      ) : period.dataTo ? (
        <span>
          נתונים עד {formatDate(period.dataTo)}, יום <span className="num">{period.daysElapsed}</span> מתוך{" "}
          <span className="num">{period.daysInMonth}</span>
        </span>
      ) : (
        <span>עוד לא נקבע עד איזה תאריך יש נתונים</span>
      )}
      {children}
    </div>
  );
}

/** התשובה שבראש המסך: כמה שכר יוצא בתקופה. */
export function PayrollHeadline({ period, summary }: { period: PeriodView; summary: ReturnType<typeof summarize> }) {
  const closed = period.status === "closed";
  const midMonth = !closed && period.daysElapsed < period.daysInMonth;
  return (
    <StatGroup className="grid-cols-2 md:grid-cols-4">
      <Stat
        className="col-span-2"
        size="lead"
        label={closed ? "סך השכר שנסגר" : midMonth ? "סך השכר עד עכשיו" : "סך השכר לתקופה"}
        value={formatShekel(summary.total)}
        hint={
          summary.failed > 0
            ? `בלי ${summary.failed} עובדים שלא חושבו`
            : summary.capped > 0
              ? `${summary.capped} עובדים הגיעו לתקרה`
              : undefined
        }
      />
      {midMonth ? <Stat label="צפי לסוף החודש" value={formatShekel(summary.forecastTotal)} hint="אם הקצב נשמר" /> : null}
      <Stat label="מזה בונוסים" value={formatShekel(summary.bonusTotal)} hint={`${summary.computed} עובדים`} />
    </StatGroup>
  );
}

function hrefFor(row: PayrollRow, period: PeriodView, basePath: string) {
  return `${basePath}/employee/${row.employeeId}?period=${period.id}`;
}

/** רשימת העובדים עם הסך לכל אחד. לחיצה על שם פותחת את הפירוט. */
export function EmployeeList({ rows, period, basePath }: { rows: PayrollRow[]; period: PeriodView; basePath: string }) {
  const columns: Array<DataListColumn<PayrollRow>> = [
    {
      key: "name",
      header: "עובד",
      primary: true,
      cell: (row) => (
        <Link href={hrefFor(row, period, basePath)} className="inline-flex min-h-touch items-center underline-offset-4 hover:underline">
          <span className="flex min-w-0 flex-col">
            <span className="break-words">{row.name}</span>
            <span className="text-sm font-normal text-ink-muted">
              {row.storeName ?? "בלי סניף"}
              {row.payScope === "manager" ? `, ${SCOPE_LABELS.manager}` : ""}
            </span>
          </span>
        </Link>
      ),
    },
    {
      key: "bonus",
      header: "בונוסים",
      numeric: true,
      cell: (row) =>
        !row.outcome.ok ? (
          "—"
        ) : row.outcome.components.every((c) => c.value === null) && row.outcome.directBonus === 0 ? (
          "אין נתון"
        ) : (
          <bdi>{formatShekel(row.outcome.bonusTotal + row.outcome.directBonus)}</bdi>
        ),
    },
    {
      key: "total",
      header: "סך הכול",
      numeric: true,
      // בטלפון הסך מוצג ליד השם, ולא שתי שורות מתחתיו.
      lead: true,
      cell: (row) =>
        row.outcome.ok ? (
          <span className="inline-flex flex-wrap items-center justify-end gap-2">
            {row.outcome.cap.applied ? <Badge>תקרה</Badge> : null}
            {row.outcome.warnings.length > 0 ? <Badge tone="warning">חסר נתון</Badge> : null}
            <bdi className="font-medium text-ink">{formatShekel(row.outcome.total)}</bdi>
          </span>
        ) : (
          <Badge tone="danger">לא חושב</Badge>
        ),
    },
  ];

  return (
    <DataList
      caption="שכר לפי עובד"
      compact
      columns={columns}
      rows={rows}
      rowKey={(row) => String(row.employeeId)}
      empty={
        <EmptyState icon={<PayrollIcon />} title="אין עובדים בתקופה">
          <p>עובדים פעילים מופיעים כאן אוטומטית. מוסיפים עובדים במסך ההגדרות.</p>
        </EmptyState>
      }
    />
  );
}

/** מה דורש טיפול לפני שאפשר לסמוך על הסכום: עובדים שלא חושבו, והסיבה לכל אחד. */
export function NeedsAttention({ rows, period, basePath }: { rows: PayrollRow[]; period: PeriodView; basePath: string }) {
  const failed = rows.filter((row) => !row.outcome.ok);
  if (failed.length === 0) return null;
  return (
    <Section title="דורש טיפול">
      <ul className="flex flex-col divide-y divide-line rounded-lg bg-danger-soft px-4">
        {failed.map((row) => (
          <li key={row.employeeId} className="flex flex-col gap-0.5 py-3">
            <Link href={hrefFor(row, period, basePath)} className="font-medium text-ink underline-offset-4 hover:underline">
              {row.name}
            </Link>
            <span className="text-sm text-danger">{row.outcome.ok ? "" : row.outcome.message}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** מצב שבו אי אפשר לחשב לאף אחד: אין תקופה, או שאין לה כללים. לא מוצג שום סכום. */
export function PeriodProblemState({ problem, rulesHref }: { problem: "no_period" | "no_rules"; rulesHref: string }) {
  if (problem === "no_period") {
    return (
      <EmptyState
        icon={<PayrollIcon />}
        title="עוד לא נפתחה תקופת שכר"
        action={
          <ButtonLink variant="primary" href={rulesHref}>
            פתיחת תקופה
          </ButtonLink>
        }
      >
        <p>שכר מחושב לפי תקופה חודשית עם כללי בונוס משלה. פותחים תקופה, מגדירים לה כללים ותעריפים, ומפעילים אותה.</p>
      </EmptyState>
    );
  }
  return (
    <EmptyState
      icon={<PayrollIcon />}
      title="לתקופה הזאת אין כללי בונוס, ולכן השכר לא חושב"
      action={
        <ButtonLink variant="primary" href={rulesHref}>
          הגדרת כללים
        </ButtonLink>
      }
    >
      <p>המערכת לא מחשבת שכר לפי כללים של תקופה אחרת ולא לפי ברירת מחדל. עד שיוגדרו כללים לתקופה, לא יוצג כאן שום סכום.</p>
      <p>אפשר להעתיק את הכללים מהתקופה הקודמת ולתקן מה שהשתנה.</p>
    </EmptyState>
  );
}
