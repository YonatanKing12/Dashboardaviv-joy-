import { formatNumber, formatShekel } from "@/lib/format";
import { DataList, EmptyState, Section, Stat, StatGroup, type DataListColumn } from "@/ui";
import { PayrollIcon } from "@/ui/icons";
import { goalProgress } from "../domain/portal";
import type { ManagerScreen, TeamSale } from "../types";
import { Breakdown } from "./breakdown";
import { formatMetric } from "./display";
import { TierLadder } from "./goal-bar";
import { PeriodLine } from "./owner-screen";

/**
 * מסך המנהל: היעדים והביצועים של הסניף שלו, מכירות הצוות (מחזור בלבד),
 * והשכר של עצמו. אין כאן שכר, שעות או בונוס של אף עובד אחר: ה-RLS לא מחזיר
 * אותם למנהל, והמסך לא מבקש אותם.
 */
export function ManagerView({ screen }: { screen: ManagerScreen }) {
  const { period, own, team } = screen;
  if (!period) {
    return (
      <EmptyState icon={<PayrollIcon />} title="עוד לא נפתחה תקופה לחודש הזה">
        <p>היעדים של הסניף יופיעו כאן כשהבעלים יפעיל את התקופה החודשית.</p>
      </EmptyState>
    );
  }

  const result = own?.outcome.ok ? own.outcome : null;
  const goals = result ? result.components.filter((c) => c.tiers.length > 0).map(goalProgress) : [];
  const reached = goals.filter((g) => g.component.reached !== null).length;
  const main = goals[0] ?? null;
  const teamTotal = team.reduce((sum, t) => sum + (t.revenue ?? 0), 0);
  const hasTeamData = team.some((t) => t.revenue !== null);

  const columns: Array<DataListColumn<TeamSale>> = [
    { key: "name", header: "עובד", primary: true, cell: (row) => <span className="break-words">{row.name}</span> },
    { key: "docs", header: "עסקאות", numeric: true, cell: (row) => (row.docs === null ? "אין נתון" : formatNumber(row.docs)) },
    { key: "revenue", header: "מחזור", numeric: true, cell: (row) => (row.revenue === null ? "אין נתון" : <bdi>{formatShekel(row.revenue)}</bdi>) },
  ];

  return (
    <>
      <div className="flex flex-col gap-5">
        <PeriodLine period={period} />
        {main && main.component.value !== null ? (
          <>
            <StatGroup className="grid-cols-2">
              <Stat
                className="col-span-2"
                size="lead"
                label={`${main.component.label} של ${screen.storeName ?? "הסניף"}`}
                value={formatMetric(main.component.value, main.component.unit)}
                hint={
                  main.done
                    ? "המדרגה הגבוהה ביותר הושגה"
                    : main.component.next
                      ? `חסרים ${formatMetric(main.component.next.gap, main.component.unit)} למדרגה הבאה`
                      : undefined
                }
              />
              <Stat label="יעדים עם מדרגה שהושגה" value={`${formatNumber(reached)} / ${formatNumber(goals.length)}`} />
              {main.component.forecastValue !== null && period.status !== "closed" ? (
                <Stat label="צפי לסוף החודש" value={formatMetric(main.component.forecastValue, main.component.unit)} hint="אם הקצב נשמר" />
              ) : null}
            </StatGroup>
            <TierLadder component={main.component} size="lg" />
          </>
        ) : !own ? (
          <p className="max-w-prose text-ink-muted">
            המשתמש שלך לא מקושר לרשומת עובד, ולכן יעדי הסניף והשכר שלך לא מוצגים. פנו לבעלים כדי לקשר.
          </p>
        ) : !own.outcome.ok ? (
          <p className="max-w-prose rounded-md bg-warning-soft px-3.5 py-2.5 text-warning">{own.outcome.message}</p>
        ) : (
          <p className="max-w-prose text-ink-muted">נתוני הסניף לתקופה עוד לא הועלו.</p>
        )}
      </div>

      {goals.length > 1 ? (
        <Section title="יעדי הסניף">
          <ul className="divide-y divide-line border-y border-line">
            {goals.slice(1).map((goal) => {
              const c = goal.component;
              return (
                <li key={c.categoryKey} className="flex flex-col gap-2 py-3.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="font-medium text-ink">{c.label}</span>
                    <span className="num text-sm text-ink-muted">
                      {c.value === null ? (
                        "אין נתון"
                      ) : (
                        <bdi>
                          <span className="text-ink">{formatMetric(c.value, c.unit)}</span>
                          {goal.target !== null && !goal.done ? <> / {formatMetric(goal.target, c.unit)}</> : null}
                        </bdi>
                      )}
                    </span>
                  </div>
                  <TierLadder component={c} />
                </li>
              );
            })}
          </ul>
        </Section>
      ) : null}

      <Section title="מכירות הצוות החודש" aside={hasTeamData ? <span className="num text-sm text-ink-muted">{formatShekel(teamTotal)}</span> : undefined}>
        <DataList
          caption="מחזור לפי עובד בסניף"
          columns={columns}
          rows={team}
          rowKey={(row) => String(row.employeeId)}
          empty={<p className="text-ink-muted">אין עובדים משויכים לסניף.</p>}
        />
        <p className="text-xs text-ink-muted">מוצג מחזור בלבד. שכר ובונוס של עובד נראים רק לו ולבעלים.</p>
      </Section>

      {result ? (
        <Section title="השכר שלי">
          <Breakdown result={result} showForecast={period.status !== "closed"} audience="self" ladders={false} />
        </Section>
      ) : null}
    </>
  );
}
