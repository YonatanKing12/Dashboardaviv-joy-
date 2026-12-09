import { formatDate, formatShekel } from "@/lib/format";
import { EmptyState, Money, Page, Section, Stat, StatGroup } from "@/ui";
import { FinanceIcon } from "@/ui/icons";
import type { CheckFlowData } from "../types";
import { checksLabel, DateRange, FinanceNav, weekdayName } from "./parts";

/** תזרים השיקים לשלושים הימים הקרובים: שבוע בשבוע, ובכל שבוע הימים שיוצא בהם שיק. */
export function FlowScreen({ data, base }: { data: CheckFlowData; base: string }) {
  const { flow, today } = data;
  const maxWeek = Math.max(...flow.weeks.map((w) => w.out), 1);

  return (
    <Page>
      <FinanceNav base={base} current="flow" />

      <StatGroup className="grid-cols-2">
        <Stat
          size="lead"
          className="col-span-2"
          label="יוצא בשיקים בשלושים הימים הקרובים"
          value={formatShekel(flow.totalOut)}
          hint={
            <>
              <DateRange from={flow.from} to={flow.to} />
            </>
          }
        />
        {flow.peakDay ? (
          <Stat label="היום הכבד ביותר" value={formatShekel(flow.peakDay.out)} hint={`${weekdayName(flow.peakDay.date)}, ${formatDate(flow.peakDay.date)}`} />
        ) : null}
        {flow.totalIn > 0 ? <Stat label="נכנס בשיקים מלקוחות" value={formatShekel(flow.totalIn)} tone="positive" /> : null}
      </StatGroup>

      {flow.count === 0 ? (
        <EmptyState icon={<FinanceIcon />} title="אין שיקים בשלושים הימים הקרובים">
          <p>התזרים נבנה מהשיקים הפתוחים. אם אמורים לצאת שיקים בתקופה הזאת, כדאי לייבא קובץ שיקים עדכני מקומקס.</p>
        </EmptyState>
      ) : (
        <Section title="שבוע בשבוע">
          <ul className="flex flex-col">
            {flow.weeks.map((week) => {
              const days = week.days.filter((d) => d.count > 0);
              return (
                <li key={week.start} className="border-b border-line last:border-b-0">
                  <details className="group">
                    <summary className="flex min-h-touch cursor-pointer list-none flex-col gap-2 py-3 [&::-webkit-details-marker]:hidden">
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="text-sm text-ink-muted">
                          <DateRange from={week.start} to={week.end} />
                        </span>
                        <Money value={week.out} className="font-medium text-ink" />
                      </div>
                      {/* אורך הפס יחסי לשבוע הכבד ביותר */}
                      <div className="h-2 rounded-full bg-sunken" aria-hidden="true">
                        <div className="h-2 rounded-full bg-ink-muted" style={{ width: `${Math.round((week.out / maxWeek) * 100)}%` }} />
                      </div>
                      <span className="text-sm text-ink-muted">
                        {week.count === 0 ? (
                          "אין שיקים"
                        ) : (
                          <>
                            {checksLabel(week.count)}.{" "}
                            <span className="underline underline-offset-4 group-open:hidden">פירוט לפי יום</span>
                            <span className="hidden underline underline-offset-4 group-open:inline">הסתרת הפירוט</span>
                          </>
                        )}
                      </span>
                    </summary>
                    {days.length > 0 ? (
                      <ul className="mb-4 flex flex-col gap-3 ps-3">
                        {days.map((day) => (
                          <li key={day.date}>
                            <div className="flex items-baseline justify-between gap-4 text-sm">
                              <span className="font-medium text-ink">
                                {day.date === today ? "היום" : weekdayName(day.date)}, <span className="num">{formatDate(day.date)}</span>
                              </span>
                              <Money value={day.out} className="font-medium" />
                            </div>
                            <ul className="mt-1">
                              {(data.checksByDay[day.date] ?? []).map((check) => (
                                <li key={check.id} className="flex items-baseline justify-between gap-4 py-0.5 text-sm text-ink-muted">
                                  <span className="min-w-0 break-words">
                                    {check.partyName}
                                    {check.direction === "incoming" ? " (נכנס)" : ""}
                                  </span>
                                  <Money value={check.amount} />
                                </li>
                              ))}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </details>
                </li>
              );
            })}
          </ul>
          <p className="max-w-prose text-sm text-ink-muted">התזרים כאן הוא שיקים בלבד. הכנסות ממכירות והוצאות אחרות לא נכללות.</p>
        </Section>
      )}
    </Page>
  );
}
