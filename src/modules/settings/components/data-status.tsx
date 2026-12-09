import { cx } from "@/lib/cx";
import { formatDate, formatDateTime } from "@/lib/format";
import { Badge, Page, Section, Stat, StatGroup } from "@/ui";
import { dataDomains, summarizeDataStatus } from "../domain/data-status";
import type { DataStatusRow } from "../types";
import { BackLink, Notice } from "./parts";

const HEADLINE_TONES = {
  positive: "text-accent",
  warning: "text-warning",
  danger: "text-danger",
  neutral: "text-ink",
} as const;

type DataStatusScreenProps = { basePath: string; status: DataStatusRow | null; now: Date };

export function DataStatusScreen({ basePath, status, now }: DataStatusScreenProps) {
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
    </Page>
  );
}
