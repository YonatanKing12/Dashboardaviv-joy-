import { formatNumber } from "@/lib/format";
import { EmptyState, Section } from "@/ui";
import { AlertIcon, ReceiptsIcon } from "@/ui/icons";
import { missingSettings } from "../domain/settings";
import type { TodayData } from "../view-models";
import { FollowUpList, type ExecutionAction } from "./follow-up-list";
import { LineBoard, type DecideAction } from "./line-board";
import { TodaySummary } from "./today-summary";

type Props = {
  data: TodayData;
  decideAction: DecideAction;
  doneAction: ExecutionAction;
  cancelAction: ExecutionAction;
};

/** המסך הראשי: מה דורש החלטה, מה ממתין לביצוע, ומה תקוע אחרי שהחלון נסגר. */
export function TodayView({ data, decideAction, doneAction, cancelAction }: Props) {
  const missing = missingSettings(data.settings);
  if (missing.length > 0) {
    return (
      <EmptyState icon={<AlertIcon />} title="חסרה הגדרה, ולכן אי אפשר לדעת מה דורש החלטה">
        <p>במסד חסר ערך עבור: {missing.join(", ")}. בלי זה המערכת לא יודעת מתי חלון ההחזרה נסגר, והיא לא מנחשת.</p>
        <p>בעל המערכת יכול למלא את הערך במסך ההגדרות של הקליטות.</p>
      </EmptyState>
    );
  }

  if (!data.hasAnyReceipts) {
    return (
      <EmptyState icon={<ReceiptsIcon />} title="עוד לא נטענו תעודות כניסה">
        <p>כאן תופיע רשימת מה שדורש החלטה היום: סחורה יקרה שנכנסה, עוד לא נמכרה, וחלון ההחזרה שלה עומד להיסגר.</p>
        <p>הרשימה תתמלא לבד אחרי שתעודות הכניסה מקומקס ייטענו למערכת. אין מה לעשות כאן בינתיים.</p>
      </EmptyState>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-6">
        <TodaySummary
          needsDecision={data.needsDecision}
          watchingCount={data.watchingCount}
          nextWatching={data.nextWatching}
          salesThrough={data.salesThrough}
        />
        {data.needsDecision.length > 0 ? (
          <LineBoard
            lines={data.needsDecision}
            transferTargets={data.transferTargets}
            decideAction={decideAction}
            variant="urgent"
          />
        ) : null}
        {data.inWindowTruncated ? (
          <p className="text-sm text-warning">יש יותר שורות בתוך החלון ממה שמוצג כאן. מטפלים באלה, והבאות יופיעו.</p>
        ) : null}
      </div>

      {data.followUps.length > 0 ? (
        <Section title="ממתין לביצוע">
          <FollowUpList items={data.followUps} doneAction={doneAction} cancelAction={cancelAction} />
        </Section>
      ) : null}

      {data.stuck.length > 0 ? (
        <section className="flex flex-col gap-4 border-t border-line pt-6">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-bold text-ink">החלון נסגר, והסחורה עוד כאן</h2>
            <p className="max-w-prose text-sm text-ink-muted">
              {data.stuckCount === 1 ? "שורה אחת" : <><span className="num">{formatNumber(data.stuckCount)}</span> שורות</>} שכבר אי
              אפשר להחזיר לספק. עדיין אפשר לתת הנחה או להעביר לסניף אחר.
              {data.stuckCount > data.stuck.length ? " מוצגות הגדולות ביותר." : ""}
            </p>
          </div>
          <LineBoard
            lines={data.stuck}
            transferTargets={data.transferTargets}
            decideAction={decideAction}
            variant="stuck"
            initialCount={3}
          />
        </section>
      ) : null}
    </>
  );
}
