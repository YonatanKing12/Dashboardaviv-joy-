"use client";

import { useRef, useState, useTransition } from "react";
import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { readFileAsText } from "@/lib/upload";
import { Button, Stat, StatGroup, Tabs } from "@/ui";
import { convertXlsxFile, runReconciliation } from "../actions";
import type { ReconPair, ReconRow } from "../domain/reconcile";
import type { ReconciliationView } from "../types";
import { Money, Notice } from "./parts";

const SHOWN = 200;

function Rows({ rows, empty }: { rows: ReconRow[]; empty: string }) {
  if (rows.length === 0) return <p className="text-ink-muted">{empty}</p>;
  return (
    <>
      <ul>
        {rows.slice(0, SHOWN).map((row) => (
          <li key={row.id} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
            <span className="min-w-0">
              <span className="block break-words font-medium text-ink">{row.description ?? (row.amount > 0 ? "חיוב" : "תשלום או זיכוי")}</span>
              <span className="text-sm text-ink-muted">
                <span className="num">{formatDate(row.date)}</span>
                {row.ref ? (
                  <>
                    , מספר <bdi className="num">{row.ref}</bdi>
                  </>
                ) : null}
              </span>
            </span>
            <Money value={row.amount} agorot />
          </li>
        ))}
      </ul>
      {rows.length > SHOWN ? (
        <p className="pt-2 text-sm text-ink-muted">
          מוצגות <span className="num">{SHOWN}</span> הראשונות מתוך <span className="num">{formatNumber(rows.length)}</span>.
        </p>
      ) : null}
    </>
  );
}

function Pairs({ pairs, empty, showDiff }: { pairs: ReconPair[]; empty: string; showDiff: boolean }) {
  if (pairs.length === 0) return <p className="text-ink-muted">{empty}</p>;
  return (
    <>
      <ul>
        {pairs.slice(0, SHOWN).map((pair) => (
          <li key={pair.theirs.id} className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
            <span className="min-w-0">
              <span className="block break-words font-medium text-ink">{pair.ours.description ?? "תנועה"}</span>
              <span className="text-sm text-ink-muted">
                <span className="num">{formatDate(pair.theirs.date)}</span>
                {pair.theirs.ref ? (
                  <>
                    , מספר <bdi className="num">{pair.theirs.ref}</bdi>
                  </>
                ) : null}
                {pair.by === "month_amount" ? ", זוהה לפי חודש וסכום" : ""}
              </span>
              {showDiff ? (
                <span className="block text-sm text-ink-muted">
                  אצלנו <Money value={pair.ours.amount} agorot />, אצל הספק <Money value={pair.theirs.amount} agorot />
                </span>
              ) : null}
            </span>
            <Money value={showDiff ? pair.diff : pair.theirs.amount} agorot className={showDiff ? "text-danger" : undefined} />
          </li>
        ))}
      </ul>
      {pairs.length > SHOWN ? (
        <p className="pt-2 text-sm text-ink-muted">
          מוצגות <span className="num">{SHOWN}</span> הראשונות מתוך <span className="num">{formatNumber(pairs.length)}</span>.
        </p>
      ) : null}
    </>
  );
}

/** התאמת כרטסת: מעלים את הכרטסת שהספק שלח ורואים מה תואם ומה חסר בכל צד. לא שומר דבר. */
export function ReconcileScreen({ supplierId, initialResult = null }: { supplierId: number; initialResult?: ReconciliationView | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ReconciliationView | null>(initialResult);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    setError(null);
    startTransition(async () => {
      const read = await readFileAsText(chosen, convertXlsxFile);
      if (!read.ok) return setError(read.message);
      try {
        const response = await runReconciliation({ supplierId, fileName: chosen.name, text: read.text });
        if (!response.ok) return setError(response.message);
        setResult(response.result);
      } catch {
        setError("אין חיבור לשרת. בדוק את הרשת ונסה שוב.");
      } finally {
        if (input.current) input.current.value = "";
      }
    });
  }

  const picker = (
    <>
      <input ref={input} type="file" accept=".xlsx,.csv,.txt,.tsv,.xls,.html,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
      <Button variant={result ? "secondary" : "primary"} loading={pending} onClick={() => input.current?.click()}>
        {result ? "בחירת קובץ אחר" : "בחירת קובץ הכרטסת"}
      </Button>
    </>
  );

  if (!result) {
    return (
      <div className="flex max-w-prose flex-col items-start gap-3">
        <p className="text-ink-muted">
          מעלים את הכרטסת שהספק שלח כקובץ אקסל (xlsx) או CSV, עם עמודת תאריך ועמודות חובה וזכות (או עמודת סכום אחת). המערכת משווה אותה לתנועות שלנו באותם תאריכים. שום דבר לא
          נשמר ולא משתנה.
        </p>
        {picker}
        <p className="text-sm text-ink-muted">קובצי PDF ותמונות לא נתמכים בגרסה הזאת. אם הספק שלח PDF, מבקשים ממנו את הכרטסת כקובץ אקסל.</p>
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </div>
    );
  }

  const diff = result.balanceDiff;
  const agree = diff !== null && Math.abs(diff) <= 1;
  const issues = result.missingOurs.length + result.missingTheirs.length + result.amountDiff.length;

  return (
    <div className="flex flex-col gap-8">
      <StatGroup className="grid-cols-2">
        <Stat
          size="lead"
          className="col-span-2"
          label="ההפרש ביתרה"
          tone={diff === null ? "default" : agree ? "positive" : "danger"}
          value={diff === null ? "אין נתון" : formatShekel(Math.abs(diff), { agorot: true })}
          hint={
            diff === null
              ? "בקובץ אין יתרת סגירה."
              : agree
                ? "היתרות זהות."
                : diff > 0
                  ? "לפי הספק אנחנו חייבים יותר ממה שרשום אצלנו."
                  : "לפי הספק אנחנו חייבים פחות ממה שרשום אצלנו."
          }
        />
        <Stat
          label="היתרה אצל הספק"
          value={formatShekel(result.theirClosing, { agorot: true })}
          hint={result.closingFrom === "sum" ? "חושבה מחיבור השורות בקובץ" : "מעמודת היתרה בקובץ"}
        />
        <Stat label="החוב אצלנו" value={formatShekel(result.ourBalance, { agorot: true })} hint="שיקים פתוחים ותנועות ידניות" />
      </StatGroup>

      <div className="max-w-prose text-sm text-ink-muted">
        <p dir="ltr" className="break-all text-end">
          {result.fileName}
        </p>
        <p>
          תנועות מתאריך <span className="num">{formatDate(result.range.from)}</span> עד <span className="num">{formatDate(result.range.to)}</span>.{" "}
          {issues === 0 ? "כל השורות תואמות." : issues === 1 ? "שורה אחת דורשת בדיקה." : `${formatNumber(issues)} שורות דורשות בדיקה.`}
        </p>
        <p className="mt-2">
          היתרה אצל הספק היא יתרה חשבונאית, והחוב אצלנו הוא שיקים פתוחים ותנועות ידניות. לכן הפרש ביתרה לא תמיד אומר שחסר משהו: בודקים את השורות שלמטה.
        </p>
      </div>

      {result.rejected.length > 0 ? (
        <Notice>
          <span className="num">{formatNumber(result.rejected.length)}</span> שורות בקובץ לא נקראו ולא משתתפות בהשוואה. הראשונה: שורה{" "}
          <span className="num">{result.rejected[0]?.line}</span>, {result.rejected[0]?.reason}.
        </Notice>
      ) : null}

      <Tabs
        label="תוצאות ההתאמה"
        defaultTab={result.missingOurs.length > 0 ? "ours" : result.missingTheirs.length > 0 ? "theirs" : result.amountDiff.length > 0 ? "diff" : "ok"}
        tabs={[
          {
            id: "ours",
            label: `חסר אצלנו (${formatNumber(result.missingOurs.length)})`,
            content: <Rows rows={result.missingOurs} empty="כל מה שמופיע אצל הספק מופיע גם אצלנו." />,
          },
          {
            id: "theirs",
            label: `חסר אצל הספק (${formatNumber(result.missingTheirs.length)})`,
            content: <Rows rows={result.missingTheirs} empty="כל מה שמופיע אצלנו מופיע גם אצל הספק." />,
          },
          {
            id: "diff",
            label: `סכום שונה (${formatNumber(result.amountDiff.length)})`,
            content: <Pairs pairs={result.amountDiff} showDiff empty="אין מסמך שמופיע בשני הצדדים בסכום אחר." />,
          },
          {
            id: "ok",
            label: `תואם (${formatNumber(result.matched.length)})`,
            content: <Pairs pairs={result.matched} showDiff={false} empty="אף שורה לא הותאמה." />,
          },
        ]}
      />

      <div className="flex flex-col items-start gap-3">
        {picker}
        {error ? <Notice tone="danger">{error}</Notice> : null}
      </div>
    </div>
  );
}
