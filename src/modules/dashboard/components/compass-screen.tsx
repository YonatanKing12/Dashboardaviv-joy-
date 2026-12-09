import Link from "next/link";
import { ButtonLink, EmptyState, Section } from "@/ui";
import { ChevronDownIcon, CompassIcon } from "@/ui/icons";
import { monthLabel } from "../domain/dates";
import type { CompassResult } from "../types";
import { AnomalyNotes } from "./anomaly-notes";
import { BranchList } from "./branch-list";
import { CellcomLine } from "./cellcom-line";
import { DailyTrend } from "./daily-trend";
import { Headline } from "./headline";
import { compassHref, type CompassLinks } from "./links";
import { MonthPicker } from "./month-picker";
import { SupportStats } from "./support-stats";

type CompassScreenProps = {
  result: CompassResult;
  /** איפה המסך יושב: "/" באמת, נתיב אחר בתצוגה המקדימה. */
  base?: string;
  keep?: Record<string, string>;
};

/**
 * המצפן. סדר המסך: התשובה (מכירות וצפי), מה חריג אם יש, שלושה מספרים תומכים,
 * המגמה היומית, ואז הסניפים. מקבל נתונים מוכנים; לא ניגש למסד.
 */
export function CompassScreen({ result, base = "/", keep }: CompassScreenProps) {
  if (result.status === "no_data_yet") {
    return (
      <EmptyState icon={<CompassIcon />} title="עוד אין נתוני מכירות">
        <p>המצפן מתמלא אחרי שהמכירות מקומקס נטענות למערכת בפעם הראשונה. הטעינה רצה כל לילה.</p>
        <p>אם עבר יותר מיום והמסך עדיין ריק, כדאי לבדוק עם מי שמתחזק את המערכת שהטעינה הלילית עובדת.</p>
      </EmptyState>
    );
  }

  if (result.status === "no_branch") {
    return (
      <EmptyState icon={<CompassIcon />} title="המשתמש שלך לא משויך לסניף">
        <p>המצפן מציג לכל מנהל את הסניף שלו, ולמשתמש שלך עוד לא נקבע סניף.</p>
        <p>בעל המערכת יכול לשייך אותך לסניף במסך ההגדרות. אחרי זה יופיעו כאן המכירות.</p>
      </EmptyState>
    );
  }

  const { view, nav, viewer } = result;
  const links: CompassLinks = { base, keep, latestMonth: nav.latest };
  const isBranch = view.scope.kind === "branch";
  const branchId = view.scope.kind === "branch" && viewer.canSeeNetwork ? view.scope.storeId : null;
  const showBackToNetwork = isBranch && viewer.canSeeNetwork;

  return (
    <>
      <header className="flex flex-col gap-1">
        {showBackToNetwork ? (
          <Link
            href={compassHref(links, { month: view.month })}
            className="-ms-1 inline-flex min-h-touch items-center gap-1 self-start text-sm text-ink-muted hover:text-ink"
          >
            <ChevronDownIcon className="size-4 -rotate-90" />
            לכל הרשת
          </Link>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 className="text-lg font-bold text-ink [overflow-wrap:anywhere]">
            {view.scope.kind === "network" ? "כל הרשת" : view.scope.name}
          </h2>
          <div className="-me-2.5">
            <MonthPicker month={view.month} previous={nav.previous} next={nav.next} branch={branchId} links={links} />
          </div>
        </div>
      </header>

      {view.forecast.status === "no_data" || view.asOf === null ? (
        <EmptyState
          title={`אין מכירות רשומות ב${monthLabel(view.month)}`}
          action={
            view.month !== nav.latest ? (
              <ButtonLink href={compassHref(links, { month: nav.latest, branch: branchId })}>
                לחודש האחרון שיש לו נתונים
              </ButtonLink>
            ) : undefined
          }
        >
          <p>
            {isBranch
              ? "לסניף הזה לא נרשמה אף מכירה בחודש הזה. ייתכן שהוא לא פעל, או שהמכירות שלו עוד לא נטענו."
              : "לחודש הזה לא נטענו מכירות מקומקס."}
          </p>
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-col gap-6">
            <Headline month={view.month} asOf={view.asOf} forecast={view.forecast} />
            <AnomalyNotes view={view} links={links} />
            <SupportStats view={view} />
          </div>

          <Section title="המכירות יום אחרי יום">
            <DailyTrend
              key={`${view.month}-${isBranch ? view.scope.kind + branchId : "network"}`}
              days={view.trend}
              average={view.forecast.dailyPace}
              missingLabel={isBranch ? "אין מכירות רשומות" : "אין נתונים"}
            />
          </Section>

          {view.branches.length > 1 ? (
            <Section title="הסניפים">
              <BranchList view={view} links={links} />
            </Section>
          ) : null}

          {view.cellcom ? <CellcomLine cellcom={view.cellcom} /> : null}
        </>
      )}
    </>
  );
}
