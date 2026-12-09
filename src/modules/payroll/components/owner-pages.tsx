import Link from "next/link";
import { formatShekel } from "@/lib/format";
import { DownloadLink, EmptyState, Section, Stat, StatGroup } from "@/ui";
import { AlertIcon } from "@/ui/icons";
import type { PayrollScreen } from "../types";
import type { AdjustmentView, PayrollRow, PeriodView } from "../types";
import { Adjustments } from "./adjustments";
import { Breakdown } from "./breakdown";
import { SCOPE_LABELS } from "./display";
import { EmployeeList, NeedsAttention, PayrollHeadline, PeriodLine, PeriodProblemState } from "./owner-screen";
import { ClosePeriodButton, DataDateForm, PeriodPicker } from "./period-controls";

/**
 * גוף מסך השכר של הבעלים. העמוד האמיתי והתצוגה המקדימה מרכיבים את אותו רכיב,
 * ונבדלים רק בנתונים ובכתובות.
 */
export function OwnerPayroll({
  screen,
  basePath,
  exportHref,
  rulesHref,
}: {
  screen: PayrollScreen;
  basePath: string;
  exportHref: string;
  rulesHref: string;
}) {
  const { period } = screen;
  if (screen.problem || !period) {
    return (
      <>
        {period ? <PeriodLine period={period} /> : null}
        <PeriodProblemState problem={screen.problem ?? "no_period"} rulesHref={rulesHref} />
        <PeriodPicker periods={screen.periods} currentId={period?.id ?? null} basePath={basePath} />
      </>
    );
  }

  const blockedReason =
    screen.summary.failed > 0
      ? `${screen.summary.failed} עובדים לא חושבו. אי אפשר לסגור עד שזה מתוקן.`
      : period.daysElapsed < period.daysInMonth
        ? "הנתונים עוד לא מגיעים עד סוף החודש. עדכנו את התאריך לפני הסגירה."
        : null;

  return (
    <>
      <div className="flex flex-col gap-5">
        <PeriodLine period={period}>{period.status === "active" ? <DataDateForm period={period} /> : null}</PeriodLine>
        <PayrollHeadline period={period} summary={screen.summary} />
        <div className="flex flex-wrap gap-2">
          <DownloadLink href={`${exportHref}&format=xlsx`}>קובץ לרואה החשבון (אקסל)</DownloadLink>
          <DownloadLink href={exportHref} variant="ghost">
            אותו קובץ כ-CSV
          </DownloadLink>
          {period.status === "active" ? <ClosePeriodButton period={period} blockedReason={blockedReason} /> : null}
        </div>
      </div>
      <NeedsAttention rows={screen.rows} period={period} basePath={basePath} />
      <Section title="לפי עובד" aside={<PeriodPicker periods={screen.periods} currentId={period.id} basePath={basePath} />}>
        <EmployeeList rows={screen.rows} period={period} basePath={basePath} />
      </Section>
    </>
  );
}

/** פירוט של עובד אחד, לבעלים: הסכום, איך חושב כל רכיב, וההתאמות הידניות. */
export function EmployeeDetail({
  row,
  period,
  adjustments,
  backHref,
}: {
  row: PayrollRow;
  period: PeriodView;
  adjustments: AdjustmentView[];
  backHref: string;
}) {
  const closed = period.status === "closed";
  return (
    <>
      <Link href={backHref} className="inline-flex min-h-touch items-center text-sm text-ink-muted underline-offset-4 hover:underline">
        חזרה לכל העובדים
      </Link>
      <div className="flex flex-col gap-4">
        <div>
          <h2 className="text-xl font-bold break-words text-ink">{row.name}</h2>
          <p className="text-ink-muted">
            {SCOPE_LABELS[row.payScope]}, {row.storeName ?? "בלי סניף"}
          </p>
        </div>
        <PeriodLine period={period} />
        {row.outcome.ok ? (
          <StatGroup className="grid-cols-2">
            <Stat
              className="col-span-2"
              size="lead"
              label={closed ? "שכר שנסגר" : "שכר עד עכשיו"}
              value={formatShekel(row.outcome.total, { agorot: !Number.isInteger(row.outcome.total) })}
              hint={row.outcome.cap.applied ? "אחרי תקרה" : undefined}
            />
          </StatGroup>
        ) : null}
      </div>

      {row.outcome.ok ? (
        <Section title="איך זה מחושב">
          <Breakdown result={row.outcome} showForecast={!closed} audience="owner" />
        </Section>
      ) : (
        <EmptyState icon={<AlertIcon />} title="השכר של העובד לא חושב">
          <p>{row.outcome.message}</p>
          <p>המערכת לא משלימה נתון חסר מתקופה אחרת או מברירת מחדל. אחרי שמגדירים את מה שחסר במסך כללי הבונוס, הסכום יופיע כאן.</p>
        </EmptyState>
      )}

      <Section title="תוספות וניכויים ידניים">
        <Adjustments periodId={period.id} employeeId={row.employeeId} items={adjustments} locked={closed} />
      </Section>
    </>
  );
}
