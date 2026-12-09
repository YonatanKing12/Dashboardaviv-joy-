import { cx } from "@/lib/cx";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { BackLink, Badge, Notice, Page, Section, Stat, StatGroup } from "@/ui";
import { dataDomains, describeIngestRun, summarizeDataStatus } from "../domain/data-status";
import type { DataStatusRow, IngestRunRow } from "../types";

const HEADLINE_TONES = {
  positive: "text-accent",
  warning: "text-warning",
  danger: "text-danger",
  neutral: "text-ink",
} as const;

const RUN_BADGE = { positive: "positive", warning: "warning", danger: "danger", neutral: "neutral" } as const;

/** 14 הריצות האחרונות: מתי, איך נגמרה, כמה שורות. השאר מאחורי "פרטים". */
function RecentRuns({ runs }: { runs: IngestRunRow[] }) {
  if (runs.length === 0) {
    return <p className="max-w-prose text-ink-muted">עוד לא הייתה אף ריצה. הראשונה תופיע כאן אחרי הלילה הראשון.</p>;
  }
  return (
    <ul className="flex max-w-prose flex-col divide-y divide-line border-y border-line">
      {runs.map((row) => {
        const run = describeIngestRun(row, { day: formatDate, count: formatNumber });
        return (
          <li key={run.id} className="flex flex-col py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="num text-ink">{formatDateTime(run.startedAt)}</span>
              <Badge tone={RUN_BADGE[run.tone]}>{run.outcome}</Badge>
            </div>
            <p className="text-sm text-ink-muted">
              {run.rows === null ? (
                "עוד רצה, אין עדיין מספר שורות"
              ) : (
                <>
                  <span className="num">{formatNumber(run.rows)}</span> שורות נכנסו למערכת
                </>
              )}
            </p>
            <details className="group">
              <summary className="inline-flex min-h-touch cursor-pointer items-center text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-ink">
                פרטים
              </summary>
              <dl className="flex flex-col gap-1.5 pb-2 text-sm">
                {run.details.map((detail) => (
                  <div key={detail.label} className="flex justify-between gap-4">
                    <dt className="text-ink-muted">{detail.label}</dt>
                    <dd className="num text-end text-ink">{detail.value}</dd>
                  </div>
                ))}
                {run.rawError ? (
                  <div className="flex flex-col gap-1 pt-1">
                    <dt className="text-ink-muted">הודעת השגיאה, כפי שנרשמה. למי שמתחזק את המערכת:</dt>
                    <dd dir="ltr" className="rounded-md bg-sunken px-3 py-2 text-start font-mono text-xs break-words whitespace-pre-wrap text-ink">
                      {run.rawError}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

type DataStatusScreenProps = {
  basePath: string;
  status: DataStatusRow | null;
  /** הריצות האחרונות, מהחדשה לישנה. null: הרשימה לא נטענה. */
  runs: IngestRunRow[] | null;
  now: Date;
};
export function DataStatusScreen({ basePath, status, runs, now }: DataStatusScreenProps) {
  const summary = summarizeDataStatus(status, now);
  const domains = dataDomains(status);
  const waiting = status?.unclassified_stores ?? 0;

  return (
    <Page>
      <BackLink href={basePath}>הגדרות</BackLink>

      <section className="flex flex-col gap-6">
        <div className="flex max-w-prose flex-col gap-1.5">
          <h2 className={cx("text-2xl font-bold", HEADLINE_TONES[summary.tone])}>{summary.headline}</h2>
          <p className="text-ink-muted">{summary.detail}</p>
        </div>

        <StatGroup className="grid-cols-1 sm:grid-cols-3">
          <Stat
            label="הנתונים מגיעים עד"
            value={summary.dataThrough ? formatDate(summary.dataThrough) : "אין נתון"}
            hint="היום האחרון שיש לו מכירות"
          />
          <Stat
            label="הריצה האחרונה"
            value={status?.last_run_at ? formatDateTime(status.last_run_at) : "אין נתון"}
            hint={summary.runLabel}
            tone={summary.tone === "danger" ? "danger" : "default"}
          />
          <Stat
            label="הריצה האחרונה שהצליחה"
            value={status?.last_success_at ? formatDateTime(status.last_success_at) : "אין נתון"}
          />
        </StatGroup>
      </section>

      {waiting > 0 ? (
        <Notice
          title={waiting === 1 ? "מחסן אחד מחכה לסיווג" : `${waiting} מחסנים מחכים לסיווג`}
          action={{ href: `${basePath}/stores`, label: "לסיווג" }}
        >
          עד שמסווגים אותם, המלאי שלהם לא נספר.
        </Notice>
      ) : null}

      <Section title="עד מתי מגיע כל סוג נתונים">
        <dl className="flex max-w-prose flex-col divide-y divide-line border-y border-line">
          {domains.map((domain) => (
            <div key={domain.key} className="flex min-h-touch items-center justify-between gap-4 py-2.5">
              <dt className="text-ink">{domain.label}</dt>
              <dd className="flex items-center gap-2.5">
                {domain.behind ? <Badge tone="warning">מאחור</Badge> : null}
                {domain.through ? (
                  <span className="num">{formatDate(domain.through)}</span>
                ) : (
                  <span className="text-ink-muted">אין נתון</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
        <p className="max-w-prose text-sm text-ink-muted">
          הנתונים נטענים מקומקס פעם בלילה. תעודות כניסה לא מגיעות כל יום, ולכן התאריך שלהן יכול להיות מוקדם יותר.
        </p>
      </Section>
      <Section title="הריצות האחרונות">
        {runs === null ? (
          <p className="max-w-prose text-ink-muted">רשימת הריצות לא נטענה. נסה לרענן את העמוד.</p>
        ) : (
          <RecentRuns runs={runs} />
        )}
      </Section>
    </Page>
  );
}
