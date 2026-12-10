"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { formatDate, formatNumber } from "@/lib/format";
import { readFileAsText } from "@/lib/upload";
import { Button, ButtonLink, Money, Notice, useToast } from "@/ui";
import { confirmCheckImport, convertXlsxFile, previewCheckImport } from "../actions";
import type { CheckImportPreview, ImportPreviewRow } from "../types";

function Line({ label, count, amount, tone }: { label: string; count: number; amount?: number; tone?: "danger" }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
      <dt className={tone === "danger" && count > 0 ? "text-danger" : "text-ink"}>{label}</dt>
      <dd className="flex items-baseline gap-3">
        {amount !== undefined && count > 0 ? <Money value={amount} className="text-sm text-ink-muted" /> : null}
        <span className="num min-w-8 text-end font-medium">{formatNumber(count)}</span>
      </dd>
    </div>
  );
}

function Sample({ title, rows, count }: { title: string; rows: ImportPreviewRow[]; count: number }) {
  if (rows.length === 0) return null;
  return (
    <details>
      <summary className="inline-flex min-h-touch cursor-pointer items-center text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-ink">{title}</summary>
      <ul className="mb-2">
        {rows.map((row, i) => (
          <li key={`${row.checkNumber}-${i}`} className="flex items-baseline justify-between gap-4 border-b border-line py-2 text-sm last:border-b-0">
            <span className="min-w-0 break-words">
              {row.partyName}
              <span className="block text-ink-muted">
                שיק <bdi className="num">{row.checkNumber}</bdi>, <span className="num">{formatDate(row.dueDate)}</span>
              </span>
            </span>
            <Money value={row.amount} />
          </li>
        ))}
      </ul>
      {count > rows.length ? (
        <p className="text-sm text-ink-muted">
          ועוד <span className="num">{formatNumber(count - rows.length)}</span>.
        </p>
      ) : null}
    </details>
  );
}

/**
 * ייבוא שיקים מקובץ קומקס: בחירת קובץ, תצוגה מקדימה של מה שיקרה, ואישור.
 * שום דבר לא נשמר לפני האישור.
 */
export function CheckImport({ base, initialPreview = null }: { base: string; initialPreview?: CheckImportPreview | null }) {
  const router = useRouter();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ fileName: string; text: string } | null>(null);
  const [preview, setPreview] = useState<CheckImportPreview | null>(initialPreview);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function reset() {
    setFile(null);
    setPreview(null);
    setError(null);
    if (input.current) input.current.value = "";
  }

  function choose(chosen: File | undefined) {
    if (!chosen) return;
    setError(null);
    setPreview(null);
    setSaved(null);
    startTransition(async () => {
      const read = await readFileAsText(chosen, convertXlsxFile);
      if (!read.ok) return setError(read.message);
      const payload = { fileName: chosen.name, text: read.text };
      try {
        const result = await previewCheckImport(payload);
        if (!result.ok) return setError(result.message);
        setFile(payload);
        setPreview(result.preview);
      } catch {
        setError("אין חיבור לשרת. בדוק את הרשת ונסה שוב.");
      }
    });
  }

  function confirm() {
    if (!file || !preview) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await confirmCheckImport({ ...file, token: preview.token });
        if (!result.ok) return setError(result.message);
        toast({ title: result.message ?? "השיקים נשמרו", tone: "positive" });
        setSaved(result.message ?? "השיקים נשמרו.");
        reset();
        router.refresh();
      } catch {
        setError("אין חיבור לשרת. לא ברור אם הייבוא נשמר: בדוק במסך השיקים לפני שמנסים שוב.");
      }
    });
  }

  return (
    <div className="flex max-w-prose flex-col gap-6">
      {saved ? (
        <div className="flex flex-col items-start gap-3">
          <Notice tone="neutral">{saved}</Notice>
          <ButtonLink href={`${base}/checks`} variant="primary">
            למסך השיקים
          </ButtonLink>
        </div>
      ) : null}

      {!preview ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-ink-muted">
            מעלים את דוח השיקים מקומקס, כקובץ אקסל (xlsx) או CSV. לפני שמשהו נשמר תוצג כאן תצוגה מקדימה: כמה שיקים חדשים, כמה כבר קיימים, ומה נדחה.
          </p>
          <input
            ref={input}
            type="file"
            accept=".xlsx,.csv,.txt,.tsv,.xls,.html,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            id="checks-file"
            // הכפתור שמתחת הוא שפותח את בחירת הקובץ; השדה עצמו לא עוצר את המקלדת ולא מוקרא בלי שם.
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => choose(e.target.files?.[0])}
          />
          <Button variant="primary" loading={pending} onClick={() => input.current?.click()}>
            בחירת קובץ
          </Button>
          <p className="text-sm text-ink-muted">שיקים שהוקלדו ידנית ושיקים ששינית (דחייה, ביטול, הערה) לא משתנים בייבוא.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <div>
            <h2 className="text-lg font-bold text-ink">תצוגה מקדימה</h2>
            <p className="mt-1 break-all text-sm text-ink-muted">
              <bdi>{preview.fileName}</bdi>, <span className="num">{formatNumber(preview.rowsInFile)}</span> שורות. עוד לא נשמר דבר.
            </p>
          </div>

          {preview.blocker ? <Notice tone="danger">{preview.blocker}</Notice> : null}

          <dl>
            <Line label="שיקים חדשים שייכנסו" count={preview.added.count} amount={preview.added.total} />
            <Line label="זהים לשיקים שכבר קיימים" count={preview.identical} />
            <Line label="שיקים ששינית ידנית, נשארים כמו שהם" count={preview.protectedRows.count} />
            <Line label="יימחקו, כי אינם בקובץ" count={preview.removed.count} amount={preview.removed.total} />
            <Line label="שורות שנדחו" count={preview.rejected.length} tone="danger" />
          </dl>

          {preview.unlinked > 0 ? (
            <Notice>
              {preview.unlinked === 1 ? "שיק אחד בקובץ לא זוהה" : `${formatNumber(preview.unlinked)} שיקים בקובץ לא זוהו`} כספק מהרשימה. שיק כזה נשמר עם שם המוטב, אבל לא נספר ביתרה של אף ספק.
            </Notice>
          ) : null}

          <div className="flex flex-col">
            <Sample title="אילו שיקים חדשים" rows={preview.added.sample} count={preview.added.count} />
            <Sample title="אילו שיקים יימחקו" rows={preview.removed.sample} count={preview.removed.count} />
            <Sample title="אילו שיקים נשארים כמו שהם" rows={preview.protectedRows.sample} count={preview.protectedRows.count} />
            {preview.rejected.length > 0 ? (
              <details open={Boolean(preview.blocker)}>
                <summary className="inline-flex min-h-touch cursor-pointer items-center text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-ink">
                  למה שורות נדחו
                </summary>
                <ul className="mb-2">
                  {preview.rejected.map((row) => (
                    <li key={row.line} className="border-b border-line py-2 text-sm last:border-b-0">
                      <span className="font-medium text-ink">
                        שורה <span className="num">{row.line}</span>: {row.reason}
                      </span>
                      <span className="mt-0.5 block break-words text-ink-muted">{row.text}</span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>

          {error ? <Notice tone="danger">{error}</Notice> : null}

          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button onClick={reset} disabled={pending}>
              {preview.blocker ? "בחירת קובץ אחר" : "ביטול, לא לשמור"}
            </Button>
            {!preview.blocker ? (
              <Button variant="primary" loading={pending} disabled={!file} onClick={confirm}>
                שמירת השיקים
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {!preview && error ? <Notice tone="danger">{error}</Notice> : null}
    </div>
  );
}
