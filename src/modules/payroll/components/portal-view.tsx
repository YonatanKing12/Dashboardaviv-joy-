import { formatNumber, formatShekel } from "@/lib/format";
import { ButtonLink, EmptyState, Section } from "@/ui";
import { CheckIcon, PortalIcon } from "@/ui/icons";
import { portalSummary, type GoalProgress } from "../domain/portal";
import { monthLabel } from "../domain/rules";
import type { DailyTargetView, PayrollRow, PeriodView } from "../types";
import { Breakdown } from "./breakdown";
import { formatMetric } from "./display";
import { TierLadder } from "./goal-bar";

/** הקישור לרישום מכירת סלקום. המסך עצמו נבנה במודול הסלקום (‎/portal/cellcom). */
export const CELLCOM_SALE_PATH = "/portal/cellcom";

function GoalRow({ goal }: { goal: GoalProgress }) {
  const c = goal.component;
  return (
    <li className="flex flex-col gap-2.5 py-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex items-center gap-1.5 font-medium text-ink">
          {goal.done ? <CheckIcon className="size-4 text-accent" aria-label="הושג עד הסוף" /> : null}
          {c.label}
        </span>
        <span className="num shrink-0 text-sm text-ink-muted">
          {c.value === null ? (
            "אין נתון עדיין"
          ) : (
            <bdi>
              <span className="text-ink">{formatMetric(c.value, c.unit)}</span>
              {goal.target !== null && !goal.done ? <> / {formatMetric(goal.target, c.unit)}</> : null}
            </bdi>
          )}
        </span>
      </div>
      <TierLadder component={c} />
      <p className="text-sm text-ink-muted">
        {c.value === null ? (
          "הנתון של היעד הזה עוד לא הועלה החודש."
        ) : c.blockedByGate ? (
          "היעד הזה מותנה ברווחיות, והיא עוד לא הושגה."
        ) : goal.done ? (
          <>כל המדרגות הושגו. {formatShekel(c.amount)} בונוס.</>
        ) : c.next ? (
          <>
            {c.amount > 0 ? <>צברת {formatShekel(c.amount)}. </> : null}
            עוד <bdi className="num font-medium text-ink">{formatMetric(c.next.gap, c.unit)}</bdi>
            {c.next.extraBonus > 0 ? (
              <>
                {" "}
                ומתווספים <bdi className="num font-medium text-accent-ink">{formatShekel(c.next.extraBonus)}</bdi>
              </>
            ) : (
              " למדרגה הבאה"
            )}
            {c.next.onTrack ? ". בקצב שלך זה קורה החודש." : "."}
          </>
        ) : null}
      </p>
    </li>
  );
}

/**
 * האזור האישי של העובד. מסך של טלפון: מספר אחד גדול, סולם התקדמות, ופירוט מתחת.
 * כל הסכומים מגיעים מ-computePayroll דרך portalSummary; אין כאן חישוב.
 */
export function PortalView({
  period,
  own,
  todayTargets,
  cellcomHref = CELLCOM_SALE_PATH,
}: {
  period: PeriodView | null;
  own: PayrollRow | null;
  todayTargets: DailyTargetView[];
  cellcomHref?: string;
}) {
  const cellcomLink = (
    <ButtonLink href={cellcomHref} variant="secondary" block>
      רישום מכירת סלקום
    </ButtonLink>
  );

  if (!period || !own) {
    return (
      <div className="mx-auto flex w-full max-w-prose flex-col gap-6">
        <EmptyState icon={<PortalIcon />} title={period ? "החשבון שלך עוד לא מחובר לנתוני העובד" : "עוד לא נפתחה תקופה לחודש הזה"}>
          {period ? (
            <p>כדי לראות יעדים ובונוס, מנהל המערכת צריך לקשר את המשתמש שלך לרשומת העובד שלך.</p>
          ) : (
            <p>היעדים והבונוס יופיעו כאן כשהתקופה החודשית תיפתח.</p>
          )}
        </EmptyState>
        {cellcomLink}
      </div>
    );
  }

  if (!own.outcome.ok) {
    return (
      <div className="mx-auto flex w-full max-w-prose flex-col gap-6">
        <EmptyState icon={<PortalIcon />} title="הבונוס של החודש עוד לא מחושב">
          <p>{own.outcome.message}</p>
          <p>זה לא תלוי בך. כשזה יוגדר, הנתונים יופיעו כאן.</p>
        </EmptyState>
        {cellcomLink}
      </div>
    );
  }

  const result = own.outcome;
  const summary = portalSummary(result);
  const closed = period.status === "closed";
  const daysLeft = Math.max(0, period.daysInMonth - period.daysElapsed);
  const main = summary.main;
  const others = summary.goals.slice(1);

  return (
    <div className="mx-auto flex w-full max-w-prose flex-col gap-9">
      <header className="flex flex-col gap-5">
        <div>
          <p className="text-ink-muted">
            {closed ? `הבונוס שלך ב${monthLabel(period.month)}` : `הבונוס שלך ב${monthLabel(period.month)}, עד עכשיו`}
          </p>
          <p className="num mt-1 text-[3.5rem] leading-none font-medium tracking-tight text-ink">
            <bdi>{formatShekel(summary.earnedBonus)}</bdi>
          </p>
          <p className="mt-3 text-ink-muted">
            {closed ? (
              "החודש נסגר. זה הסכום הסופי."
            ) : summary.forecastBonus > summary.earnedBonus ? (
              <>
                בקצב הזה תסיים את החודש עם{" "}
                <bdi className="num font-medium text-accent-ink">{formatShekel(summary.forecastBonus)}</bdi>.{" "}
                {daysLeft > 0 ? `נשארו ${formatNumber(daysLeft)} ימים.` : ""}
              </>
            ) : summary.goalsTotal > 0 && summary.goalsReached === 0 ? (
              `עוד לא נסגרה מדרגה. ${daysLeft > 0 ? `נשארו ${formatNumber(daysLeft)} ימים.` : ""}`
            ) : (
              `${formatNumber(summary.goalsReached)} מתוך ${formatNumber(summary.goalsTotal)} יעדים עם מדרגה שהושגה.`
            )}
          </p>
        </div>

        {main ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-bold text-ink">{main.component.label}</span>
              <span className="num text-sm text-ink-muted">
                {main.component.value === null ? "אין נתון עדיין" : <bdi className="text-ink">{formatMetric(main.component.value, main.component.unit)}</bdi>}
              </span>
            </div>
            <TierLadder component={main.component} size="lg" />
            <p className="text-ink">
              {main.component.value === null ? (
                "הנתון עוד לא הועלה החודש."
              ) : main.done ? (
                "הגעת למדרגה הגבוהה ביותר."
              ) : main.component.next ? (
                <>
                  חסרים לך <bdi className="num font-bold">{formatMetric(main.component.next.gap, main.component.unit)}</bdi> למדרגה הבאה
                  {main.component.next.extraBonus > 0 ? (
                    <>
                      , ששווה עוד <bdi className="num font-bold text-accent-ink">{formatShekel(main.component.next.extraBonus)}</bdi>
                    </>
                  ) : null}
                  .
                  {main.component.next.perDayNeeded !== null ? (
                    <span className="mt-1 block text-sm text-ink-muted">
                      זה <bdi className="num">{formatMetric(Math.ceil(main.component.next.perDayNeeded), main.component.unit)}</bdi> ביום, בימים שנשארו.
                    </span>
                  ) : null}
                </>
              ) : null}
            </p>
          </div>
        ) : null}
      </header>

      {todayTargets.length > 0 ? (
        <Section title="היעד של היום">
          <ul className="flex flex-col gap-2">
            {todayTargets.map((t) => (
              <li key={t.id} className="flex items-baseline justify-between gap-3 rounded-lg bg-accent-soft px-4 py-3 text-accent-ink">
                <span>
                  {t.metricLabel}
                  {t.employeeId === null ? " (כל הסניף)" : ""}
                  {t.note ? <span className="block text-sm">{t.note}</span> : null}
                </span>
                <bdi className="num text-xl font-medium">{formatMetric(t.value, t.unit)}</bdi>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {cellcomLink}

      {others.length > 0 ? (
        <Section title="שאר היעדים">
          <ul className="divide-y divide-line border-y border-line">
            {others.map((goal) => (
              <GoalRow key={goal.component.categoryKey} goal={goal} />
            ))}
          </ul>
        </Section>
      ) : null}

      <details className="group">
        <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-3 border-y border-line font-bold text-ink [&::-webkit-details-marker]:hidden">
          <span>השכר שלי החודש</span>
          <span className="num font-medium">
            <bdi>{formatShekel(result.total, { agorot: !Number.isInteger(result.total) })}</bdi>
          </span>
        </summary>
        <div className="pt-2">
          <Breakdown result={result} showForecast={!closed} audience="self" />
        </div>
      </details>
    </div>
  );
}
