import { formatDate } from "@/lib/format";
import { Badge, ButtonLink, EmptyState, Money, Page, Pager } from "@/ui";
import { FinanceIcon } from "@/ui/icons";
import type { ChecksScreenData, CheckView } from "../types";
import { AddCheck, CheckActions } from "./check-actions";
import { checksLabel, DateRange, FinanceNav, ViewLinks, weekdayName } from "./parts";

function CheckItem({ check, today }: { check: CheckView; today: string }) {
  return (
    <li className="flex items-center justify-between gap-2 border-b border-line py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="break-words font-medium text-ink">{check.partyName}</div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
          <span>
            {check.dueDate === today ? "היום, " : check.state === "open" ? `${weekdayName(check.dueDate)}, ` : ""}
            <span className="num">{formatDate(check.dueDate)}</span>
          </span>
          {check.checkNumber ? (
            <span>
              שיק <bdi className="num">{check.checkNumber}</bdi>
            </span>
          ) : null}
          {check.source === "manual" ? <Badge>הוקלד ידנית</Badge> : null}
          {check.source === "import" && check.editedManually ? <Badge>שונה ידנית</Badge> : null}
          {!check.linked ? <Badge tone="warning">בלי ספק מקושר</Badge> : null}
        </div>
        {check.notes ? <div className="mt-1 break-words text-sm text-ink-muted">{check.notes}</div> : null}
      </div>
      <Money value={check.amount} className="shrink-0" />
      <CheckActions check={check} />
    </li>
  );
}

const WEEK_NAMES = ["שבעת הימים הקרובים", "השבוע שאחריו"];

/** מסך השיקים: עתידיים לפי שבוע, ורשימות של שיקים שנפרעו או בוטלו. */
export function ChecksScreen({ data, base }: { data: ChecksScreenData; base: string }) {
  const self = `${base}/checks`;
  const hrefFor = (page: number) => (data.view === "open" ? `${self}?page=${page}` : `${self}?view=${data.view}&page=${page}`);

  return (
    <Page>
      <FinanceNav base={base} current="checks" />

      <div className="flex flex-col gap-2 sm:flex-row">
        <AddCheck suppliers={data.suppliers} today={data.today} />
        <ButtonLink href={`${self}/import`}>ייבוא מקובץ קומקס</ButtonLink>
      </div>

      <ViewLinks
        label="אילו שיקים להציג"
        items={[
          { href: self, label: "עתידיים", active: data.view === "open" },
          { href: `${self}?view=paid`, label: "נפרעו", active: data.view === "paid" },
          { href: `${self}?view=canceled`, label: "מבוטלים", active: data.view === "canceled" },
        ]}
      />

      {data.total === 0 ? (
        <EmptyState icon={<FinanceIcon />} title={data.view === "open" ? "אין שיקים עתידיים" : data.view === "paid" ? "אין שיקים שנפרעו" : "אין שיקים מבוטלים"}>
          {data.view === "open" ? (
            <p>שיק מופיע כאן עד תאריך הפירעון שלו. מייבאים את קובץ השיקים מקומקס, או מוסיפים שיק ידנית.</p>
          ) : data.view === "paid" ? (
            <p>כאן מופיע כל שיק שתאריכו עבר או שסומן כנפרע.</p>
          ) : (
            <p>שיק שמבטלים נשמר כאן לתיעוד, ואפשר להחזיר אותו.</p>
          )}
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-ink-muted">
            {checksLabel(data.total)}
            {data.totalAmount !== null ? (
              <>
                , סך הכול <Money value={data.totalAmount} className="font-medium text-ink" />
              </>
            ) : null}
          </p>

          {data.weeks.map((week) => (
            <section key={week.index} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-4 border-b border-line-strong pb-2">
                <h2 className="min-w-0">
                  {WEEK_NAMES[week.index] ? <span className="block font-bold text-ink">{WEEK_NAMES[week.index]}</span> : null}
                  <span className={WEEK_NAMES[week.index] ? "block whitespace-nowrap text-sm text-ink-muted" : "block whitespace-nowrap text-sm font-bold text-ink"}>
                    <DateRange from={week.start} to={week.end} />
                  </span>
                </h2>
                <Money value={week.total} className="pe-11 font-bold" />
              </div>
              <ul>
                {week.checks.map((check) => (
                  <CheckItem key={check.id} check={check} today={data.today} />
                ))}
              </ul>
            </section>
          ))}

          {data.checks.length > 0 ? (
            <ul>
              {data.checks.map((check) => (
                <CheckItem key={check.id} check={check} today={data.today} />
              ))}
            </ul>
          ) : null}

          <Pager page={data.page} pageCount={data.pageCount} hrefFor={hrefFor} />
        </>
      )}
    </Page>
  );
}
